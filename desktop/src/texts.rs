//! The host's dialog texts: the player's language from the backend, English fallbacks before
//! the backend has sent them, and `{0}` placeholders.

use std::collections::HashMap;

use serde_json::Value;

/// English texts used until the backend sends the player's language, and for keys it leaves out.
const FALLBACK: &[(&str, &str)] = &[
    ("title", "OpenAlienNations"),
    (
        "closeInGame",
        "A game is running. Unsaved progress will be lost.\n\nClose OpenAlienNations anyway?",
    ),
    (
        "webview2Missing",
        "OpenAlienNations needs the Microsoft Edge WebView2 Runtime, which is not installed on \
         this computer.\n\nOpen the download page now?",
    ),
    (
        "backendFailed",
        "The game server stopped unexpectedly.\n\nThe log files are in:\n{0}",
    ),
    ("useFolder", "Alien Nations was found in:\n{0}\n\nUse this folder?"),
    ("pickFolder", "Please choose the folder where Alien Nations is installed."),
    ("invalidFolder", "No Alien Nations game files were found in:\n{0}"),
    ("openLogFolder", "Open the log folder?"),
];

/// A set of dialog texts keyed like the contract's `texts` objects.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Texts {
    entries: HashMap<String, String>,
}

impl Texts {
    /// An empty set: every lookup gives the English fallback.
    pub fn new() -> Texts {
        Texts::default()
    }

    /// Takes the string entries of a JSON `texts` object; other values are ignored.
    pub fn from_json(value: Option<&Value>) -> Texts {
        let mut texts = Texts::new();
        if let Some(Value::Object(map)) = value {
            for (key, value) in map {
                if let Some(text) = value.as_str().filter(|t| !t.trim().is_empty()) {
                    texts.entries.insert(key.clone(), text.to_owned());
                }
            }
        }
        texts
    }

    /// Adds or replaces entries from another set.
    pub fn merge(&mut self, other: Texts) {
        self.entries.extend(other.entries);
    }

    /// The text for a key, or its English fallback, or the key itself for unknown keys.
    pub fn get<'a>(&'a self, key: &'a str) -> &'a str {
        if let Some(text) = self.entries.get(key) {
            return text;
        }
        FALLBACK
            .iter()
            .find(|(k, _)| *k == key)
            .map(|(_, text)| *text)
            .unwrap_or(key)
    }
}

/// Replaces `{0}`, `{1}`, ... with the given values. Unknown placeholders stay as they are.
pub fn fill(template: &str, values: &[&str]) -> String {
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let after = &rest[open + 1..];
        let replaced = after.find('}').and_then(|close| {
            let index: usize = after[..close].parse().ok().filter(|_| close > 0 && close <= 3)?;
            Some((values.get(index)?, close))
        });
        match replaced {
            Some((value, close)) => {
                out.push_str(value);
                rest = &after[close + 1..];
            }
            None => {
                out.push('{');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn fallbacks_cover_every_contract_key() {
        let texts = Texts::new();
        for key in [
            "title",
            "closeInGame",
            "webview2Missing",
            "backendFailed",
            "useFolder",
            "pickFolder",
            "invalidFolder",
        ] {
            assert_ne!(texts.get(key), key, "{key} has no fallback");
        }
        assert_eq!(texts.get("title"), "OpenAlienNations");
        assert_eq!(texts.get("noSuchKey"), "noSuchKey");
    }

    #[test]
    fn backend_texts_override_fallbacks() {
        let value = json!({ "title": "Die Völker", "closeInGame": "Wirklich beenden?", "n": 3, "empty": " " });
        let mut texts = Texts::new();
        texts.merge(Texts::from_json(Some(&value)));
        assert_eq!(texts.get("title"), "Die Völker");
        assert_eq!(texts.get("closeInGame"), "Wirklich beenden?");
        assert_eq!(texts.get("n"), "n");
        assert_eq!(texts.get("empty"), "empty");
        assert!(texts.get("backendFailed").starts_with("The game server"));
        assert_eq!(Texts::from_json(Some(&json!("x"))), Texts::new());
        assert_eq!(Texts::from_json(None), Texts::new());
    }

    #[test]
    fn placeholders() {
        assert_eq!(fill("Use {0}?", &["C:\\Games\\AN"]), "Use C:\\Games\\AN?");
        assert_eq!(fill("{0} and {1} and {0}", &["a", "b"]), "a and b and a");
        assert_eq!(fill("no placeholder", &["a"]), "no placeholder");
        assert_eq!(fill("missing {1}", &["a"]), "missing {1}");
        assert_eq!(fill("braces {} {x} {", &["a"]), "braces {} {x} {");
        assert_eq!(fill("value with braces {0}", &["{1}"]), "value with braces {1}");
        assert_eq!(fill("{0}", &[]), "{0}");
        assert_eq!(fill("ü{0}ü", &["ä"]), "üäü");
    }
}
