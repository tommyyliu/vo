//! Email the server sends, through Resend (https://resend.com): a call to its API over HTTPS.
//!
//! The key is RESEND_API_KEY, from /etc/vo/env on the server, never from the repository. Without
//! one, as in development and the tests, an email is written to the log instead of being sent.
//! Resend sends only from a domain it has verified: playvo.org, with the DNS records it gives.

use resend_rs::Resend;
use resend_rs::types::CreateEmailBaseOptions;

/// Who an email is from, unless VO_MAIL_FROM says otherwise. Replies go to this address.
const FROM: &str = "Vo <hello@playvo.org>";

/// An email to send: plain text, and HTML for the mail apps that show it.
pub struct Email<'a> {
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
        Mail {
            resend: (!key.is_empty()).then(|| Resend::new(&key)),
            from,
        }
    }

    /// Sends `email`, and says why if it couldn't.
    pub async fn send(&self, email: &Email<'_>) -> Result<(), resend_rs::Error> {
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
            .with_html(email.html);
        let sent = resend.emails.send(message).await?;
        tracing::info!(id = %sent.id, subject = email.subject, "sent an email");
        Ok(())
    }
}
