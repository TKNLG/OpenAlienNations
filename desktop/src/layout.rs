//! Where the host finds the backend and keeps its files (contract 4.1, 4.3 and 4.5).

use std::ffi::OsString;
use std::path::{Path, PathBuf};

/// Folder next to the host executable that holds the backend.
pub const APP_FOLDER: &str = "OpenAlienNations";

/// File name of the backend executable inside [`APP_FOLDER`].
pub const BACKEND_EXE: &str = "backend.exe";

/// Name of the per-user folders (roaming storage and local app data).
pub const USER_FOLDER: &str = "OpenAlienNations";

/// Marker file inside [`APP_FOLDER`] that switches to portable storage.
pub const PORTABLE_MARKER: &str = "portable";

/// Environment variable that overrides the backend path (development only).
pub const BACKEND_ENV: &str = "OAN_BACKEND";

/// The backend executable: the override if set and not empty, else
/// `<host folder>/OpenAlienNations/backend.exe`.
pub fn backend_path(host_dir: &Path, override_path: Option<OsString>) -> PathBuf {
    match override_path {
        Some(path) if !path.is_empty() => PathBuf::from(path),
        _ => host_dir.join(APP_FOLDER).join(BACKEND_EXE),
    }
}

/// The portable-mode marker file.
pub fn portable_marker(host_dir: &Path) -> PathBuf {
    host_dir.join(APP_FOLDER).join(PORTABLE_MARKER)
}

/// The storage folder that holds `window.json` (and the backend's saves and settings):
/// `<host folder>/OpenAlienNations/data` in portable mode, else `<roaming app data>/OpenAlienNations`.
pub fn storage_dir(host_dir: &Path, portable: bool, roaming_app_data: &Path) -> PathBuf {
    if portable {
        host_dir.join(APP_FOLDER).join("data")
    } else {
        roaming_app_data.join(USER_FOLDER)
    }
}

/// Names of the log file and of the copy of the previous run's log. With `--multi` the process
/// id goes into the name so that instances do not share a file; such logs are not rotated.
pub fn log_file_names(multi_pid: Option<u32>) -> (String, Option<String>) {
    match multi_pid {
        Some(pid) => (format!("host-{pid}.log"), None),
        None => ("host.log".to_owned(), Some("host.old.log".to_owned())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_backend_path() {
        let host = Path::new("Games").join("AN");
        assert_eq!(
            backend_path(&host, None),
            host.join("OpenAlienNations").join("backend.exe")
        );
        assert_eq!(backend_path(&host, Some(OsString::new())), host.join("OpenAlienNations").join("backend.exe"));
        assert_eq!(backend_path(&host, Some("dev-backend.exe".into())), PathBuf::from("dev-backend.exe"));
    }

    #[test]
    fn storage_folder() {
        let host = Path::new("Games").join("AN");
        let roaming = Path::new("Roaming");
        assert_eq!(storage_dir(&host, false, roaming), roaming.join("OpenAlienNations"));
        assert_eq!(storage_dir(&host, true, roaming), host.join("OpenAlienNations").join("data"));
        assert_eq!(portable_marker(&host), host.join("OpenAlienNations").join("portable"));
    }

    #[test]
    fn log_names() {
        assert_eq!(log_file_names(None), ("host.log".to_owned(), Some("host.old.log".to_owned())));
        assert_eq!(log_file_names(Some(4242)), ("host-4242.log".to_owned(), None));
    }
}
