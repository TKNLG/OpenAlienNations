//! The host's command line and the backend's command line built from it.

use std::ffi::{OsStr, OsString};
use std::path::Path;

/// What the host understood from its command line.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct HostArgs {
    /// `--multi`: allow more than one instance; also passed to the backend.
    pub multi: bool,
    /// Everything after `--`, passed to the backend unchanged.
    pub passthrough: Vec<OsString>,
    /// Arguments before `--` that the host does not know (logged, otherwise ignored).
    pub ignored: Vec<OsString>,
}

/// Parses the host's arguments (without the program name).
pub fn parse<I: IntoIterator<Item = OsString>>(args: I) -> HostArgs {
    let mut parsed = HostArgs::default();
    let mut args = args.into_iter();
    for arg in args.by_ref() {
        if arg == "--" {
            break;
        } else if arg == "--multi" {
            parsed.multi = true;
        } else {
            parsed.ignored.push(arg);
        }
    }
    parsed.passthrough.extend(args);
    parsed
}

/// The backend's arguments: `--desktop --near <host folder>`, then `--multi` if given, then the
/// pass-through arguments.
pub fn backend_args(host_dir: &Path, args: &HostArgs) -> Vec<OsString> {
    let mut list: Vec<OsString> =
        vec!["--desktop".into(), "--near".into(), host_dir.as_os_str().to_owned()];
    if args.multi {
        list.push("--multi".into());
    }
    list.extend(args.passthrough.iter().cloned());
    list
}

/// Joins arguments for the log, quoting those with spaces.
pub fn display(args: &[OsString]) -> String {
    args.iter()
        .map(|a| quote(a))
        .collect::<Vec<_>>()
        .join(" ")
}

fn quote(arg: &OsStr) -> String {
    let text = arg.to_string_lossy();
    if text.is_empty() || text.contains([' ', '\t']) {
        format!("\"{text}\"")
    } else {
        text.into_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn os(list: &[&str]) -> Vec<OsString> {
        list.iter().map(OsString::from).collect()
    }

    #[test]
    fn empty_command_line() {
        assert_eq!(parse(os(&[])), HostArgs::default());
    }

    #[test]
    fn multi_and_passthrough() {
        let parsed = parse(os(&["--multi", "--what", "--", "--game", "D:\\AN", "--multi"]));
        assert!(parsed.multi);
        assert_eq!(parsed.ignored, os(&["--what"]));
        assert_eq!(parsed.passthrough, os(&["--game", "D:\\AN", "--multi"]));
    }

    #[test]
    fn multi_after_separator_is_not_the_hosts() {
        let parsed = parse(os(&["--", "--multi"]));
        assert!(!parsed.multi);
        assert_eq!(parsed.passthrough, os(&["--multi"]));
    }

    #[test]
    fn backend_command_line() {
        let dir = Path::new("Games").join("Alien Nations");
        let plain = backend_args(&dir, &HostArgs::default());
        assert_eq!(plain, vec![OsString::from("--desktop"), "--near".into(), dir.clone().into()]);
        let multi = backend_args(&dir, &parse(os(&["--multi", "--", "--game", "X"])));
        assert_eq!(
            multi,
            vec![OsString::from("--desktop"), "--near".into(), dir.clone().into(), "--multi".into(), "--game".into(), "X".into()]
        );
        assert_eq!(display(&multi[..3]), format!("--desktop --near \"{}\"", dir.display()));
    }
}
