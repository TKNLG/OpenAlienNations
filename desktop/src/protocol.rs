//! The messages of the contract (section 4.5): event lines from the backend's stdout, answer
//! lines for its stdin, and the JSON messages the page posts to the host.

use serde_json::{json, Value};

use crate::nav;
use crate::texts::Texts;
use crate::window_state::WindowMode;

/// The backend is ready: open `url` in the window.
#[derive(Clone, PartialEq)]
pub struct Ready {
    /// The launch URL. It carries the token: never log it.
    pub url: String,
    /// The loopback port, taken from `url`.
    pub port: u16,
    pub version: String,
    pub texts: Texts,
}

/// Debug output leaves out the URL's query, which holds the token.
impl std::fmt::Debug for Ready {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Ready")
            .field("url", &nav::without_query(&self.url))
            .field("port", &self.port)
            .field("version", &self.version)
            .field("texts", &self.texts)
            .finish()
    }
}

/// The backend found no game folder and waits for an answer.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct NeedGame {
    pub detected: Vec<String>,
    /// The folder that was just tried and found unusable, if any.
    pub invalid: Option<String>,
    pub texts: Texts,
}

/// An event from the backend.
#[derive(Clone, Debug, PartialEq)]
pub enum Event {
    Ready(Ready),
    NeedGame(NeedGame),
    /// A fatal error; an empty message means the backend gave none.
    Fatal(String),
}

/// One line of the backend's stdout, classified.
#[derive(Clone, Debug, PartialEq)]
pub enum Line {
    Event(Event),
    /// An `OAN_READY` line that could not be used. Its payload must not be logged.
    BadReady,
    /// Anything else: log output.
    Log(String),
}

/// Classifies one line of the backend's stdout (without the line break).
pub fn classify(line: &str) -> Line {
    let trimmed = line.trim_start_matches(['\u{feff}', ' ', '\t']);
    let (kind, payload) = match trimmed.split_once(' ') {
        Some((kind, payload)) => (kind, payload.trim()),
        None => (trimmed.trim_end(), ""),
    };
    match kind {
        "OAN_READY" => parse_ready(payload).map_or(Line::BadReady, |r| Line::Event(Event::Ready(r))),
        "OAN_NEED_GAME" => Line::Event(Event::NeedGame(parse_need_game(payload))),
        "OAN_FATAL" => Line::Event(Event::Fatal(parse_fatal(payload))),
        _ => Line::Log(line.to_owned()),
    }
}

/// True when a line must never reach the log because it may carry the launch token.
pub fn is_secret_line(line: &str) -> bool {
    line.trim_start_matches(['\u{feff}', ' ', '\t']).starts_with("OAN_READY")
}

fn parse_ready(payload: &str) -> Option<Ready> {
    let value: Value = serde_json::from_str(payload).ok()?;
    let url = value.get("url")?.as_str()?.to_owned();
    let port = nav::loopback_port(&url)?;
    let version = value.get("version").and_then(Value::as_str).unwrap_or("").to_owned();
    let texts = Texts::from_json(value.get("texts"));
    Some(Ready { url, port, version, texts })
}

/// A malformed `OAN_NEED_GAME` still asks for a folder, with the English texts.
fn parse_need_game(payload: &str) -> NeedGame {
    let Ok(value) = serde_json::from_str::<Value>(payload) else {
        return NeedGame::default();
    };
    let detected = value
        .get("detected")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();
    let invalid = value
        .get("invalid")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .map(str::to_owned);
    let texts = Texts::from_json(value.get("texts"));
    NeedGame { detected, invalid, texts }
}

/// A malformed `OAN_FATAL` gives an empty message; the host then shows its general error text.
fn parse_fatal(payload: &str) -> String {
    serde_json::from_str::<Value>(payload)
        .ok()
        .and_then(|v| v.get("message").and_then(Value::as_str).map(|m| m.trim().to_owned()))
        .unwrap_or_default()
}

/// The detected folder to offer: the first one that is not the folder that just failed.
pub fn first_candidate<'a>(detected: &'a [String], invalid: Option<&str>) -> Option<&'a str> {
    let same = |a: &str, b: &str| {
        let norm = |s: &str| s.trim_end_matches(['\\', '/']).to_lowercase();
        norm(a) == norm(b)
    };
    detected
        .iter()
        .map(String::as_str)
        .find(|folder| invalid.is_none_or(|bad| !same(folder, bad)))
}

/// The stdin answer naming the game folder.
pub fn answer_game(folder: &str) -> String {
    json!({ "game": folder }).to_string()
}

/// The stdin line that ends the backend.
pub fn answer_quit() -> String {
    json!({ "quit": true }).to_string()
}

/// A message the page posts with `window.ipc.postMessage`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PageMessage {
    Display(WindowMode),
    ToggleFullscreen,
    InGame(bool),
    Quit,
    Open(String),
}

/// Parses a page message; anything unknown or malformed gives `None`.
pub fn parse_page_message(text: &str) -> Option<PageMessage> {
    let value: Value = serde_json::from_str(text).ok()?;
    match value.get("t")?.as_str()? {
        "display" => WindowMode::parse(value.get("mode")?.as_str()?).map(PageMessage::Display),
        "toggleFullscreen" => Some(PageMessage::ToggleFullscreen),
        "inGame" => Some(PageMessage::InGame(value.get("on")?.as_bool()?)),
        "quit" => Some(PageMessage::Quit),
        "open" => Some(PageMessage::Open(value.get("url")?.as_str()?.to_owned())),
        _ => None,
    }
}

/// The script that defines `window.__oanDesktop` before the page's own scripts run. It also
/// cancels the mouse's back and forward buttons, so they never navigate inside the page.
pub fn initialization_script(mode: WindowMode) -> String {
    format!(
        "window.__oanDesktop = {{ display: \"{}\" }};\n\
         window.addEventListener('mouseup', function (e) {{\n\
         \x20 if (e.button === 3 || e.button === 4) e.preventDefault();\n\
         }}, true);\n",
        mode.as_str()
    )
}

/// The script that updates `window.__oanDesktop.display` after a mode change.
pub fn display_update_script(mode: WindowMode) -> String {
    format!(
        "(window.__oanDesktop = window.__oanDesktop || {{}}).display = \"{}\";",
        mode.as_str()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const READY: &str = r#"OAN_READY {"url":"http://127.0.0.1:50123/launch?t=deadbeef","version":"1.2.3","texts":{"title":"Die Völker","backendFailed":"Fehler, siehe {0}"}}"#;

    #[test]
    fn ready_line() {
        let Line::Event(Event::Ready(ready)) = classify(READY) else { panic!("not ready") };
        assert_eq!(ready.port, 50123);
        assert_eq!(ready.url, "http://127.0.0.1:50123/launch?t=deadbeef");
        assert_eq!(ready.version, "1.2.3");
        assert_eq!(ready.texts.get("title"), "Die Völker");
        assert_eq!(ready.texts.get("backendFailed"), "Fehler, siehe {0}");
        assert!(ready.texts.get("closeInGame").contains("Close OpenAlienNations"));
    }

    #[test]
    fn ready_debug_output_hides_the_token() {
        let Line::Event(event) = classify(READY) else { panic!("not ready") };
        let text = format!("{event:?}");
        assert!(text.contains("http://127.0.0.1:50123/launch"));
        assert!(!text.contains("deadbeef"));
    }

    #[test]
    fn ready_line_with_carriage_return_and_bom() {
        let line = format!("\u{feff}{READY}\r");
        assert!(matches!(classify(line.trim_end_matches('\r')), Line::Event(Event::Ready(_))));
        assert!(matches!(classify(&format!("{READY}   ")), Line::Event(Event::Ready(_))));
    }

    #[test]
    fn bad_ready_lines_are_withheld() {
        for line in [
            "OAN_READY",
            "OAN_READY {",
            "OAN_READY {\"url\":\"https://evil.example/\"}",
            "OAN_READY {\"url\":\"http://127.0.0.1:99999/launch?t=x\"}",
            "OAN_READY {\"version\":\"1\"}",
            "OAN_READY [1,2]",
        ] {
            assert_eq!(classify(line), Line::BadReady, "{line}");
            assert!(is_secret_line(line));
        }
        assert!(is_secret_line(" OAN_READY_SOMETHING x"));
        assert!(!is_secret_line("server listening"));
    }

    #[test]
    fn need_game_line() {
        let line = r#"OAN_NEED_GAME {"detected":["C:\\GOG\\Alien Nations","", 5],"invalid":"D:\\x","texts":{"useFolder":"Ordner {0} nehmen?"}}"#;
        let Line::Event(Event::NeedGame(need)) = classify(line) else { panic!("not need_game") };
        assert_eq!(need.detected, vec!["C:\\GOG\\Alien Nations".to_owned()]);
        assert_eq!(need.invalid.as_deref(), Some("D:\\x"));
        assert_eq!(need.texts.get("useFolder"), "Ordner {0} nehmen?");
        assert_eq!(need.texts.get("pickFolder"), Texts::new().get("pickFolder"));
    }

    #[test]
    fn malformed_need_game_still_asks() {
        for line in ["OAN_NEED_GAME", "OAN_NEED_GAME nope", "OAN_NEED_GAME {\"detected\":\"x\",\"invalid\":\"\"}"] {
            assert_eq!(classify(line), Line::Event(Event::NeedGame(NeedGame::default())), "{line}");
        }
    }

    #[test]
    fn fatal_line() {
        assert_eq!(
            classify(r#"OAN_FATAL {"message":"Port in use"}"#),
            Line::Event(Event::Fatal("Port in use".to_owned()))
        );
        assert_eq!(classify("OAN_FATAL garbage"), Line::Event(Event::Fatal(String::new())));
    }

    #[test]
    fn other_lines_are_log_output() {
        for line in ["", "listening", "OAN_SOMETHING {}", "OAN_FATALX {}", "x OAN_READY {}", "OAN_ready {}"] {
            assert_eq!(classify(line), Line::Log(line.to_owned()), "{line}");
        }
    }

    #[test]
    fn candidate_skips_the_failed_folder() {
        let detected = vec!["C:\\A\\".to_owned(), "C:\\B".to_owned()];
        assert_eq!(first_candidate(&detected, None), Some("C:\\A\\"));
        assert_eq!(first_candidate(&detected, Some("c:\\a")), Some("C:\\B"));
        assert_eq!(first_candidate(&detected[..1], Some("C:\\A")), None);
        assert_eq!(first_candidate(&[], None), None);
    }

    #[test]
    fn answers() {
        assert_eq!(answer_game("C:\\Games\\Alien \"N\""), r#"{"game":"C:\\Games\\Alien \"N\""}"#);
        assert_eq!(answer_quit(), r#"{"quit":true}"#);
        assert!(!answer_game("a\nb").contains('\n'));
    }

    #[test]
    fn page_messages() {
        use PageMessage::*;
        let cases = [
            (r#"{"t":"display","mode":"window"}"#, Some(Display(WindowMode::Window))),
            (r#"{"t":"display","mode":"fullscreen"}"#, Some(Display(WindowMode::Fullscreen))),
            (r#"{"t":"display","mode":"huge"}"#, None),
            (r#"{"t":"display"}"#, None),
            (r#"{"t":"toggleFullscreen"}"#, Some(ToggleFullscreen)),
            (r#"{"t":"inGame","on":true}"#, Some(InGame(true))),
            (r#"{"t":"inGame","on":false}"#, Some(InGame(false))),
            (r#"{"t":"inGame","on":"yes"}"#, None),
            (r#"{"t":"quit"}"#, Some(Quit)),
            (r#"{"t":"open","url":"https://example.org/"}"#, Some(Open("https://example.org/".to_owned()))),
            (r#"{"t":"open"}"#, None),
            (r#"{"t":"nope"}"#, None),
            (r#"{"type":"quit"}"#, None),
            ("quit", None),
            ("", None),
        ];
        for (text, expected) in cases {
            assert_eq!(parse_page_message(text), expected, "{text}");
        }
    }

    #[test]
    fn scripts_name_the_mode() {
        let init = initialization_script(WindowMode::Maximized);
        assert!(init.starts_with("window.__oanDesktop = { display: \"maximized\" };"));
        assert!(init.contains("e.button === 3"));
        assert_eq!(
            display_update_script(WindowMode::Fullscreen),
            "(window.__oanDesktop = window.__oanDesktop || {}).display = \"fullscreen\";"
        );
    }
}
