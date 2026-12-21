//! Requests from this site's own pages only. A page on another site can post a form here, and the
//! browser keeps the cookie the answer sets: posted to /api/guest it would make a signed-in player
//! someone else, and to /api/logout nobody, which for a guest is for good.
//!
//! A browser says which site a page is from in the Origin header, with every form, every POST and
//! every socket, and no page can change it. What sends none isn't a browser with someone's cookie
//! in it, and is let through.

use axum::extract::Request;
use axum::http::{HeaderMap, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};

use crate::errors::ApiError;

/// Refuses a request from another site's page.
pub async fn only_this_site(request: Request, next: Next) -> Response {
    if from_another_site(request.headers()) {
        return ApiError::OtherSite.into_response();
    }
    next.run(request).await
}

/// Whether a request is from a page whose site isn't the one it's sent to. A page may have no site
/// to name, as one in a sandboxed frame: its origin is "null", which is another site too.
fn from_another_site(headers: &HeaderMap) -> bool {
    let Some(origin) = headers.get(header::ORIGIN) else {
        return false;
    };
    let site = origin.to_str().ok().and_then(|url| url.split_once("://"));
    let sent_to = headers
        .get(header::HOST)
        .and_then(|host| host.to_str().ok());
    site.map(|(_, host)| host) != sent_to
}

#[cfg(test)]
mod tests {
    use axum::http::{HeaderMap, HeaderValue, header};

    use super::from_another_site;

    fn sent(origin: Option<&'static str>) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, HeaderValue::from_static("playvo.org"));
        if let Some(origin) = origin {
            headers.insert(header::ORIGIN, HeaderValue::from_static(origin));
        }
        headers
    }

    #[test]
    fn only_a_page_of_this_site_is_let_through() {
        assert!(!from_another_site(&sent(Some("https://playvo.org"))));
        assert!(!from_another_site(&sent(None)), "not a browser's");
        for origin in [
            "https://example.com",
            "https://playvo.org.example.com",
            "https://playvo.org:8443",
            "null",
        ] {
            assert!(from_another_site(&sent(Some(origin))), "{origin}");
        }
    }
}
