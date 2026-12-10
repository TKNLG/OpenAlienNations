//! The host log: `%LOCALAPPDATA%\OpenAlienNations\logs\host.log`, the previous run kept as
//! `host.old.log`. Lines carry local timestamps. The launch token must never be written here.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use windows::Win32::System::SystemInformation::GetLocalTime;

use oan_host::layout;

use super::dialogs;
use super::WINDOW_TITLE;

/// The open log file; `None` when it could not be opened (logging is then skipped).
static LOG: Mutex<Option<File>> = Mutex::new(None);

/// Opens the log file, keeping the previous run's log under its old name.
pub fn init(dir: &Path, multi_pid: Option<u32>) {
    let (name, old_name) = layout::log_file_names(multi_pid);
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let path = dir.join(name);
    if let Some(old_name) = old_name {
        let old = dir.join(old_name);
        let _ = fs::remove_file(&old);
        let _ = fs::rename(&path, &old);
    }
    if let Ok(file) = File::create(&path) {
        *LOG.lock().unwrap_or_else(PoisonError::into_inner) = Some(file);
    }
}

/// Appends one line with a timestamp. Continuation lines of multi-line messages are indented.
pub fn write(message: &str) {
    let line = format!("{} {}\r\n", timestamp(), message.trim_end().replace('\n', "\r\n    "));
    let mut log = LOG.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(file) = log.as_mut() {
        let _ = file.write_all(line.as_bytes());
        let _ = file.flush();
    }
}

/// Logs a panic and tells the player before the process ends (release builds abort on panic).
pub fn install_panic_hook(log_dir: PathBuf) {
    std::panic::set_hook(Box::new(move |info| {
        write(&format!("internal error: {info}"));
        let text = format!(
            "OpenAlienNations stopped because of an internal error.\n\nThe log files are in:\n{}",
            log_dir.display()
        );
        dialogs::error(None, WINDOW_TITLE, &text);
    }));
}

/// Local time as `YYYY-MM-DD HH:MM:SS.mmm`.
fn timestamp() -> String {
    let t = unsafe { GetLocalTime() };
    format!(
        "{:04}-{:02}-{:02} {:02}:{:02}:{:02}.{:03}",
        t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond, t.wMilliseconds
    )
}
