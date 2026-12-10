//! URL checks: which navigations stay in the window, which links go to the system browser,
//! and how URLs are shown in the log without the launch token.

use std::borrow::Cow;

/// Start of every URL the backend serves; the port follows.
const LOOPBACK: &str = "http://127.0.0.1:";

/// Longest URL handed to the system browser.
const MAX_EXTERNAL_URL: usize = 4096;

/// What to do with a navigation of the main frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NavDecision {
    /// The app's own page: let it load.
    Allow,
    /// Cancel and do nothing else.
    Block,
    /// Cancel and open the URL in the system browser instead.
    OpenExternal,
}

/// Extracts the port from the backend's ready URL `http://127.0.0.1:<port>/...`.
pub fn loopback_port(url: &str) -> Option<u16> {
    let rest = url.strip_prefix(LOOPBACK)?;
    let end = rest.find('/')?;
    let digits = &rest[..end];
    if digits.is_empty() || digits.len() > 5 || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    digits.parse::<u16>().ok().filter(|&port| port != 0)
}

/// The origin prefix of the app's pages, `http://127.0.0.1:<port>/`. The trailing slash makes
/// sure that neither a longer port nor a user-info trick (`:<port>@host`) matches.
pub fn app_prefix(port: u16) -> String {
    format!("{LOOPBACK}{port}/")
}

/// True for URLs of the app's own pages.
pub fn is_app_url(url: &str, port: u16) -> bool {
    url.starts_with(&app_prefix(port))
}

/// True for a `blob:` URL the page made itself: a file it offers as a download (a save export).
pub fn is_app_blob(url: &str, port: u16) -> bool {
    url.strip_prefix("blob:").is_some_and(|rest| is_app_url(rest, port))
}

/// True for `http`/`https` URLs that may be handed to the system browser.
pub fn is_external_http(url: &str) -> bool {
    let lower_scheme = url.get(..8).map(str::to_ascii_lowercase).unwrap_or_default();
    let rest = if lower_scheme.starts_with("http://") {
        &url[7..]
    } else if lower_scheme == "https://" {
        &url[8..]
    } else {
        return false;
    };
    !rest.is_empty()
        && !rest.starts_with('/')
        && url.len() <= MAX_EXTERNAL_URL
        && !url.chars().any(|c| c.is_control() || c.is_whitespace() || c == '"')
}

/// Decides about a navigation of the main frame. Back and forward navigations (for example the
/// mouse's side buttons) are always cancelled.
pub fn decide_navigation(url: &str, port: u16, back_or_forward: bool) -> NavDecision {
    if back_or_forward {
        NavDecision::Block
    } else if is_app_url(url, port) || is_app_blob(url, port) {
        NavDecision::Allow
    } else if is_external_http(url) {
        NavDecision::OpenExternal
    } else {
        NavDecision::Block
    }
}

/// The URL without its query and fragment, for the log.
pub fn without_query(url: &str) -> &str {
    let end = url.find(['?', '#']).unwrap_or(url.len());
    &url[..end]
}

/// Hides the value of every `t=` query parameter in a line of text, so that a launch URL
/// printed by the backend never puts the token into the log.
pub fn redact_tokens(line: &str) -> Cow<'_, str> {
    if !line.contains("?t=") && !line.contains("&t=") {
        return Cow::Borrowed(line);
    }
    let mut out = String::with_capacity(line.len());
    let mut rest = line;
    while let Some(pos) = find_token_param(rest) {
        let value_start = pos + 3;
        out.push_str(&rest[..value_start]);
        let value = &rest[value_start..];
        let value_len = value
            .find(|c: char| c.is_whitespace() || matches!(c, '&' | '#' | '"' | '\'' | ')' | '>' | ','))
            .unwrap_or(value.len());
        if value_len > 0 {
            out.push_str("<hidden>");
        }
        rest = &value[value_len..];
    }
    out.push_str(rest);
    Cow::Owned(out)
}

/// Position of the next `?t=` or `&t=` in the text.
fn find_token_param(text: &str) -> Option<usize> {
    match (text.find("?t="), text.find("&t=")) {
        (Some(a), Some(b)) => Some(a.min(b)),
        (a, b) => a.or(b),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn port_from_ready_url() {
        assert_eq!(loopback_port("http://127.0.0.1:51234/launch?t=abc"), Some(51234));
        assert_eq!(loopback_port("http://127.0.0.1:80/"), Some(80));
        assert_eq!(loopback_port("http://127.0.0.1:0/"), None);
        assert_eq!(loopback_port("http://127.0.0.1:70000/"), None);
        assert_eq!(loopback_port("http://127.0.0.1:51234"), None);
        assert_eq!(loopback_port("http://127.0.0.1:/launch"), None);
        assert_eq!(loopback_port("http://127.0.0.1:+80/"), None);
        assert_eq!(loopback_port("http://localhost:51234/"), None);
        assert_eq!(loopback_port("https://127.0.0.1:51234/"), None);
        assert_eq!(loopback_port("http://127.0.0.1:51234@evil.example/"), None);
        assert_eq!(loopback_port(""), None);
    }

    #[test]
    fn app_urls() {
        assert!(is_app_url("http://127.0.0.1:8080/", 8080));
        assert!(is_app_url("http://127.0.0.1:8080/client/?x=1", 8080));
        assert!(!is_app_url("http://127.0.0.1:8080", 8080));
        assert!(!is_app_url("http://127.0.0.1:80801/", 8080));
        assert!(!is_app_url("http://127.0.0.1:8080.evil.example/", 8080));
        assert!(!is_app_url("http://127.0.0.1:8080@evil.example/", 8080));
        assert!(!is_app_url("http://127.0.0.1:8081/", 8080));
        assert!(!is_app_url("https://127.0.0.1:8080/", 8080));
        assert!(!is_app_url("http://localhost:8080/", 8080));
        assert!(!is_app_url("about:blank", 8080));
        assert!(!is_app_url("x-http://127.0.0.1:8080/", 8080));
    }

    #[test]
    fn external_urls() {
        assert!(is_external_http("https://tknlg.github.io/OpenAlienNations/"));
        assert!(is_external_http("http://example.org"));
        assert!(is_external_http("HTTPS://example.org/a?b=c#d"));
        assert!(!is_external_http("https://"));
        assert!(!is_external_http("http:///etc/passwd"));
        assert!(!is_external_http("file:///C:/Windows/System32/calc.exe"));
        assert!(!is_external_http("javascript:alert(1)"));
        assert!(!is_external_http("ms-settings:display"));
        assert!(!is_external_http("C:\\Windows\\notepad.exe"));
        assert!(!is_external_http("https://example.org/a b"));
        assert!(!is_external_http("https://example.org/\"x"));
        assert!(!is_external_http("https://example.org/\n"));
        assert!(!is_external_http(&format!("https://example.org/{}", "a".repeat(5000))));
        assert!(!is_external_http(""));
        assert!(!is_external_http("http"));
    }

    #[test]
    fn navigation_decisions() {
        let port = 40000;
        assert_eq!(decide_navigation("http://127.0.0.1:40000/client/", port, false), NavDecision::Allow);
        assert_eq!(decide_navigation("http://127.0.0.1:40000/client/", port, true), NavDecision::Block);
        assert_eq!(decide_navigation("https://example.org/", port, false), NavDecision::OpenExternal);
        assert_eq!(decide_navigation("https://example.org/", port, true), NavDecision::Block);
        assert_eq!(decide_navigation("http://127.0.0.1:40001/", port, false), NavDecision::OpenExternal);
        assert_eq!(decide_navigation("about:blank", port, false), NavDecision::Block);
        assert_eq!(decide_navigation("file:///C:/", port, false), NavDecision::Block);
        assert_eq!(decide_navigation("data:text/html,hi", port, false), NavDecision::Block);
        // downloads of the page's own files (save export, Export all)
        assert_eq!(decide_navigation("blob:http://127.0.0.1:40000/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed", port, false), NavDecision::Allow);
        assert_eq!(decide_navigation("blob:http://127.0.0.1:40001/x", port, false), NavDecision::Block);
        assert_eq!(decide_navigation("blob:https://example.org/x", port, false), NavDecision::Block);
    }

    #[test]
    fn query_is_stripped_for_the_log() {
        assert_eq!(without_query("http://127.0.0.1:1/launch?t=secret"), "http://127.0.0.1:1/launch");
        assert_eq!(without_query("https://example.org/a#t=x"), "https://example.org/a");
        assert_eq!(without_query("https://example.org/a"), "https://example.org/a");
    }

    #[test]
    fn tokens_are_redacted() {
        assert_eq!(redact_tokens("plain line"), "plain line");
        assert_eq!(
            redact_tokens("GET /launch?t=0123abcd 302"),
            "GET /launch?t=<hidden> 302"
        );
        assert_eq!(
            redact_tokens("url http://127.0.0.1:5/launch?a=1&t=xyz&b=2 and ?t=q"),
            "url http://127.0.0.1:5/launch?a=1&t=<hidden>&b=2 and ?t=<hidden>"
        );
        assert_eq!(redact_tokens("\"/launch?t=abc\""), "\"/launch?t=<hidden>\"");
        assert_eq!(redact_tokens("empty ?t= value"), "empty ?t= value");
        assert_eq!(redact_tokens("end ?t=tok"), "end ?t=<hidden>");
    }
}
