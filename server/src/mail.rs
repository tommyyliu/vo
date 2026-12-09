//! Email the server sends, through Resend (https://resend.com): a call to its API over HTTPS.
//!
//! The key is RESEND_API_KEY, from /etc/vo/env on the server, never from the repository. Without
//! one, as in development and the tests, an email is written to the log instead of being sent.
//! Resend sends only from a domain it has verified: playvo.org, with the DNS records it gives.
//!
//! A send that fails in a way that may pass, the network or Resend having a moment, is tried again
//! three times (`RETRY_AFTER`): its waits fit in the minute after which someone can ask for the email
//! again themselves, though a try that hangs adds up to `ANSWER_WITHIN` of its own.
//! Each email carries a key of its own, so a try that reached Resend though its answer was lost
//! isn't sent twice. Once Resend has an email, delivering it, and trying again, is Resend's.

use std::future::Future;
use std::time::Duration;

use resend_rs::types::{CreateEmailBaseOptions, ErrorKind};
use resend_rs::{Error, Resend};

use crate::random;

/// Who an email is from, unless VO_MAIL_FROM says otherwise. Replies go to this address.
const FROM: &str = "Vo <hello@playvo.org>";

/// The waits before trying a failed send again, each made up to a fifth longer at random so a
/// burst of failures doesn't come back at once: 48 seconds at most in all, inside the minute after
/// which whoever was waiting can ask for another.
const RETRY_AFTER: [Duration; 3] = [
    Duration::from_secs(2),
    Duration::from_secs(8),
    Duration::from_secs(30),
];
/// The longest wait Resend's rate limit is taken at its word for.
const LONGEST_WAIT: Duration = Duration::from_secs(60);
/// How long a try may take: to connect, and in all. Without these a call that hangs waits forever.
const CONNECT_WITHIN: Duration = Duration::from_secs(5);
const ANSWER_WITHIN: Duration = Duration::from_secs(15);

/// The site's address, for links in emails: VO_SITE, or playvo.org, or in a debug build the dev
/// server. Never the request's Host, which whoever sends it chooses.
pub fn site() -> String {
    std::env::var("VO_SITE")
        .ok()
        .filter(|site| !site.is_empty())
        .unwrap_or_else(|| {
            if cfg!(debug_assertions) {
                "http://localhost:3000".into()
            } else {
                "https://playvo.org".into()
            }
        })
}

/// Bytes as hex digits.
pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// `text` made safe to put in an email's HTML, as text or in an attribute's quotes.
pub fn escape(text: &str) -> String {
    let mut safe = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => safe.push_str("&amp;"),
            '<' => safe.push_str("&lt;"),
            '>' => safe.push_str("&gt;"),
            '"' => safe.push_str("&quot;"),
            '\'' => safe.push_str("&#39;"),
            c => safe.push(c),
        }
    }
    safe
}

/// An email to send: plain text, and HTML for the mail apps that show it.
pub struct Email<'a> {
    /// The same for every try at this one email, and only this one: Resend sends one email for a
    /// key, however often it's asked to, for a day.
    pub key: &'a str,
    pub to: &'a str,
    pub subject: &'a str,
    pub text: &'a str,
    pub html: &'a str,
}

/// Sends email, or only logs it when there's no key.
#[derive(Clone)]
pub struct Mail {
    resend: Option<Resend>,
    from: String,
}

impl Mail {
    /// The mailer the environment asks for: Resend with RESEND_API_KEY, or only the log.
    pub fn from_env() -> Mail {
        let key = std::env::var("RESEND_API_KEY").unwrap_or_default();
        let from = std::env::var("VO_MAIL_FROM")
            .ok()
            .filter(|from| !from.is_empty())
            .unwrap_or_else(|| FROM.into());
        if key.is_empty() {
            tracing::info!("no RESEND_API_KEY: emails go to the log, not to anyone");
        }
        let resend = (!key.is_empty()).then(|| {
            let http = reqwest::Client::builder()
                .connect_timeout(CONNECT_WITHIN)
                .timeout(ANSWER_WITHIN)
                .build()
                .expect("an HTTP client with timeouts");
            Resend::with_client(&key, http)
        });
        Mail { resend, from }
    }

    /// Sends `email`, trying again while what went wrong may pass, and says why if it couldn't.
    pub async fn send(&self, email: &Email<'_>) -> Result<(), Error> {
        let Some(resend) = &self.resend else {
            tracing::info!(
                to = email.to,
                subject = email.subject,
                text = email.text,
                "an email, not sent: no RESEND_API_KEY"
            );
            return Ok(());
        };
        let message = CreateEmailBaseOptions::new(&self.from, [email.to], email.subject)
            .with_text(email.text)
            .with_html(email.html)
            .with_idempotency_key(email.key);
        let sent = with_retries(|| resend.emails.send(message.clone())).await?;
        tracing::info!(id = %sent.id, subject = email.subject, "sent an email");
        Ok(())
    }
}

/// What to do after a try that failed.
#[derive(Debug, PartialEq)]
enum Then {
    /// Try again, after the next of `RETRY_AFTER`.
    Retry,
    /// Try again after as long as Resend said to wait.
    RetryAfter(Duration),
    /// It would only fail again: the address, the key or the domain is wrong, or the quota's used.
    GiveUp,
}

/// Whether `error` may pass: the network, a timeout, Resend's rate limit or its own trouble.
fn then(error: &Error) -> Then {
    let passing = |status: u16| status == 429 || status >= 500;
    match error {
        Error::RateLimit {
            ratelimit_reset: Some(seconds),
            ..
        } => Then::RetryAfter(Duration::from_secs(*seconds).min(LONGEST_WAIT)),
        Error::RateLimit { .. } => Then::Retry,
        // No status: the request never got an answer, so it may never have arrived.
        Error::Http(error) => match error.status() {
            Some(status) if !passing(status.as_u16()) => Then::GiveUp,
            _ => Then::Retry,
        },
        // A 429 here is a used-up daily or monthly quota, which a minute won't change: Resend's
        // rate limit comes as `RateLimit`.
        Error::Resend { status, error } => match error.kind() {
            ErrorKind::ConcurrentIdempotentRequests | ErrorKind::ResourceLocked => Then::Retry,
            _ if *status >= 500 => Then::Retry,
            _ => Then::GiveUp,
        },
        Error::Parse {
            status: Some(status),
            ..
        } if passing(*status) => Then::Retry,
        _ => Then::GiveUp,
    }
}

/// Tries `send`, and again after each of `RETRY_AFTER` while it fails in a way that may pass.
async fn with_retries<T, F, Tried>(mut send: F) -> Result<T, Error>
where
    F: FnMut() -> Tried,
    Tried: Future<Output = Result<T, Error>>,
{
    let mut waits = RETRY_AFTER.into_iter();
    loop {
        let error = match send().await {
            Ok(sent) => return Ok(sent),
            Err(error) => error,
        };
        let wait = match (then(&error), waits.next()) {
            (Then::GiveUp, _) | (_, None) => return Err(error),
            (Then::RetryAfter(asked), Some(_)) => asked,
            (Then::Retry, Some(wait)) => wait + jitter(wait),
        };
        tracing::warn!(%error, ?wait, "couldn't send an email: trying again");
        tokio::time::sleep(wait).await;
    }
}

/// Up to a fifth of `wait`, at random.
fn jitter(wait: Duration) -> Duration {
    let fifth = (wait.as_millis() / 5) as u64;
    Duration::from_millis(random::below(fifth.max(1)).unwrap_or(0))
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use resend_rs::types::ErrorResponse;
    use tokio::time::Instant;

    use super::*;

    /// An error as Resend answers it: its status, and the name it gives the kind.
    fn refused(status: u16, name: &str) -> Error {
        Error::Resend {
            status,
            error: ErrorResponse {
                status_code: status,
                message: String::new(),
                name: name.into(),
            },
        }
    }

    fn rate_limited(reset: Option<u64>) -> Error {
        Error::RateLimit {
            body: String::new(),
            ratelimit_limit: None,
            ratelimit_remaining: None,
            ratelimit_reset: reset,
        }
    }

    #[test]
    fn what_may_pass_is_tried_again_and_what_would_fail_again_isnt() {
        assert_eq!(then(&refused(500, "internal_server_error")), Then::Retry);
        assert_eq!(then(&refused(503, "application_error")), Then::Retry);
        assert_eq!(
            then(&refused(409, "concurrent_idempotent_requests")),
            Then::Retry
        );
        assert_eq!(then(&rate_limited(None)), Then::Retry);
        assert_eq!(
            then(&rate_limited(Some(3))),
            Then::RetryAfter(Duration::from_secs(3))
        );
        assert_eq!(
            then(&rate_limited(Some(3600))),
            Then::RetryAfter(LONGEST_WAIT)
        );

        assert_eq!(then(&refused(422, "validation_error")), Then::GiveUp);
        assert_eq!(then(&refused(401, "missing_api_key")), Then::GiveUp);
        assert_eq!(then(&refused(403, "invalid_api_key")), Then::GiveUp);
        assert_eq!(
            then(&refused(409, "invalid_idempotent_request")),
            Then::GiveUp
        );
        assert_eq!(then(&refused(429, "daily_quota_exceeded")), Then::GiveUp);
        assert_eq!(then(&refused(429, "monthly_quota_exceeded")), Then::GiveUp);
        assert_eq!(then(&Error::Other("anything".into())), Then::GiveUp);
    }

    #[tokio::test]
    async fn a_request_that_never_got_an_answer_is_tried_again() {
        // Nothing listens on port 1: the connection is refused, with no answer to read a status from.
        let error = reqwest::Client::new()
            .get("http://127.0.0.1:1/")
            .send()
            .await
            .unwrap_err();
        assert_eq!(then(&Error::Http(error)), Then::Retry);
    }

    #[tokio::test(start_paused = true)]
    async fn a_send_that_fails_for_a_moment_goes_on_a_later_try() {
        let tries = Cell::new(0);
        let started = Instant::now();
        let sent = with_retries(|| {
            tries.set(tries.get() + 1);
            let failing = tries.get() < 3;
            async move {
                if failing {
                    Err(refused(503, "application_error"))
                } else {
                    Ok("sent")
                }
            }
        })
        .await;
        assert_eq!(sent.unwrap(), "sent");
        assert_eq!(tries.get(), 3);
        // After the first two waits, 2 and 8 seconds, each up to a fifth longer.
        let waited = started.elapsed();
        assert!(waited >= Duration::from_secs(10) && waited <= Duration::from_secs(12));
    }

    #[tokio::test(start_paused = true)]
    async fn a_send_that_keeps_failing_is_given_up_after_three_more_tries() {
        let tries = Cell::new(0);
        let started = Instant::now();
        let sent: Result<(), Error> = with_retries(|| {
            tries.set(tries.get() + 1);
            async { Err(refused(500, "internal_server_error")) }
        })
        .await;
        assert!(sent.is_err());
        assert_eq!(tries.get(), 4);
        // All three waits, 2, 8 and 30 seconds, each up to a fifth longer: inside the minute.
        let waited = started.elapsed();
        assert!(waited >= Duration::from_secs(40) && waited <= Duration::from_secs(48));
    }

    #[tokio::test(start_paused = true)]
    async fn a_send_that_would_only_fail_again_is_given_up_at_once() {
        let tries = Cell::new(0);
        let started = Instant::now();
        let sent: Result<(), Error> = with_retries(|| {
            tries.set(tries.get() + 1);
            async { Err(refused(422, "validation_error")) }
        })
        .await;
        assert!(sent.is_err());
        assert_eq!(tries.get(), 1);
        assert_eq!(started.elapsed(), Duration::ZERO);
    }

    #[tokio::test(start_paused = true)]
    async fn a_rate_limit_is_waited_out_as_long_as_resend_says() {
        let tries = Cell::new(0);
        let started = Instant::now();
        let sent = with_retries(|| {
            tries.set(tries.get() + 1);
            let first = tries.get() == 1;
            async move {
                if first {
                    Err(rate_limited(Some(7)))
                } else {
                    Ok(())
                }
            }
        })
        .await;
        assert!(sent.is_ok());
        assert_eq!(started.elapsed(), Duration::from_secs(7));
    }

    #[test]
    fn html_and_quotes_are_escaped() {
        assert_eq!(
            escape(r#"<a href="x">Tom & 'Jo'</a>"#),
            "&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jo&#39;&lt;/a&gt;"
        );
        assert_eq!(escape("plain-name_1"), "plain-name_1");
    }
}
