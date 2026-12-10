//! The folders the host uses: its own folder, the backend, the storage folder for `window.json`,
//! and the local app data folder for logs and the web view profile.

use std::path::{Path, PathBuf};

use windows::core::GUID;
use windows::Win32::System::Com::CoTaskMemFree;
use windows::Win32::UI::Shell::{
    FOLDERID_LocalAppData, FOLDERID_RoamingAppData, SHGetKnownFolderPath, KF_FLAG_DEFAULT,
};

use oan_host::layout;

/// All folders and files the host needs, decided once at start.
pub struct Paths {
    /// The folder of the host executable.
    pub host_dir: PathBuf,
    /// The backend executable.
    pub backend: PathBuf,
    /// Where `window.json` lives (shared with the backend's saves and settings).
    pub storage_dir: PathBuf,
    /// True when the portable marker exists and storage stays next to the executable.
    pub portable: bool,
    /// `%LOCALAPPDATA%\OpenAlienNations\logs`.
    pub log_dir: PathBuf,
    /// `%LOCALAPPDATA%\OpenAlienNations\WebView2`.
    pub webview_dir: PathBuf,
}

impl Paths {
    pub fn detect() -> Paths {
        let host_dir = std::env::current_exe()
            .ok()
            .and_then(|exe| exe.parent().map(Path::to_path_buf))
            .unwrap_or_else(|| PathBuf::from("."));
        let backend = layout::backend_path(&host_dir, std::env::var_os(layout::BACKEND_ENV));
        let portable = layout::portable_marker(&host_dir).is_file();
        let roaming = user_folder("APPDATA", &FOLDERID_RoamingAppData);
        let storage_dir = layout::storage_dir(&host_dir, portable, &roaming);
        let local = user_folder("LOCALAPPDATA", &FOLDERID_LocalAppData).join(layout::USER_FOLDER);
        Paths {
            host_dir,
            backend,
            storage_dir,
            portable,
            log_dir: local.join("logs"),
            webview_dir: local.join("WebView2"),
        }
    }

    /// The persisted window state.
    pub fn window_json(&self) -> PathBuf {
        self.storage_dir.join("window.json")
    }
}

/// A per-user folder: the environment variable the backend also uses, else the shell's known
/// folder, else the temporary folder.
fn user_folder(env_name: &str, known: &GUID) -> PathBuf {
    if let Some(value) = std::env::var_os(env_name).filter(|v| !v.is_empty()) {
        return PathBuf::from(value);
    }
    known_folder(known).unwrap_or_else(std::env::temp_dir)
}

fn known_folder(id: &GUID) -> Option<PathBuf> {
    unsafe {
        let path = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).ok()?;
        let result = path.to_string().ok().map(PathBuf::from);
        CoTaskMemFree(Some(path.0 as *const _));
        result
    }
}
