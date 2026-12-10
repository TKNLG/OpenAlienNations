//! Native dialogs (message boxes and the folder picker, through `rfd`) and opening links or
//! folders with the shell.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use rfd::{FileDialog, MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
use tao::window::Window;
use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

use oan_host::nav;

/// Icon of a message box.
#[derive(Clone, Copy)]
pub enum Level {
    Info,
    Warning,
    Error,
}

fn build(owner: Option<&Window>, level: Level, title: &str, text: &str) -> MessageDialog {
    let level = match level {
        Level::Info => MessageLevel::Info,
        Level::Warning => MessageLevel::Warning,
        Level::Error => MessageLevel::Error,
    };
    let dialog = MessageDialog::new().set_level(level).set_title(title).set_description(text);
    match owner {
        Some(window) => dialog.set_parent(window),
        None => dialog,
    }
}

/// An error message with an OK button.
pub fn error(owner: Option<&Window>, title: &str, text: &str) {
    build(owner, Level::Error, title, text).set_buttons(MessageButtons::Ok).show();
}

/// A message with an OK button.
pub fn message(owner: Option<&Window>, level: Level, title: &str, text: &str) {
    build(owner, level, title, text).set_buttons(MessageButtons::Ok).show();
}

/// A Yes/No question; true for Yes.
pub fn ask(owner: Option<&Window>, level: Level, title: &str, text: &str) -> bool {
    let result = build(owner, level, title, text).set_buttons(MessageButtons::YesNo).show();
    result == MessageDialogResult::Yes
}

/// A message with OK and Cancel; true for OK.
pub fn confirm(owner: Option<&Window>, title: &str, text: &str) -> bool {
    let result = build(owner, Level::Info, title, text)
        .set_buttons(MessageButtons::OkCancel)
        .show();
    result == MessageDialogResult::Ok
}

/// The native folder picker; `None` when cancelled.
pub fn pick_folder(owner: Option<&Window>, title: &str, start: Option<&Path>) -> Option<PathBuf> {
    let mut dialog = FileDialog::new().set_title(title);
    if let Some(dir) = start.filter(|d| d.is_dir()) {
        dialog = dialog.set_directory(dir);
    }
    if let Some(window) = owner {
        dialog = dialog.set_parent(window);
    }
    dialog.pick_folder()
}

/// Opens an `http`/`https` URL in the system browser. Other schemes are refused.
pub fn open_url(url: &str) -> bool {
    nav::is_external_http(url) && shell_open(OsStr::new(url))
}

/// Opens a folder in Explorer.
pub fn open_folder(dir: &Path) -> bool {
    shell_open(dir.as_os_str())
}

fn shell_open(target: &OsStr) -> bool {
    let target = HSTRING::from(target);
    let result = unsafe {
        ShellExecuteW(None, w!("open"), &target, PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL)
    };
    // ShellExecuteW reports success with a value greater than 32.
    result.0 as isize > 32
}
