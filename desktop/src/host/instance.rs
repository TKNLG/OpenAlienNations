//! Single instance: a named mutex; a second start brings the running window to the front.

use std::thread;
use std::time::Duration;

use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS};
use windows::Win32::System::Threading::CreateMutexW;
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowW, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE,
};

/// Window class of the game window, used to find it from a second start.
pub const WINDOW_CLASS: &str = "OpenAlienNations.Host";

/// How long a second start waits for the first instance to open its window.
const FIND_ATTEMPTS: u32 = 25;
const FIND_INTERVAL: Duration = Duration::from_millis(200);

/// Claims the instance mutex. Returns `false` when another instance holds it. The mutex stays
/// held until the process ends. If the mutex cannot be created at all, the host runs anyway.
pub fn claim() -> bool {
    unsafe {
        match CreateMutexW(None, false, w!("Local\\OpenAlienNations.Host")) {
            Ok(handle) => {
                if GetLastError() == ERROR_ALREADY_EXISTS {
                    let _ = CloseHandle(handle);
                    false
                } else {
                    // Deliberately never closed: the mutex lives as long as the process.
                    true
                }
            }
            Err(_) => true,
        }
    }
}

/// Brings the running instance's window to the front, restoring it when minimised. Waits a few
/// seconds in case that instance is still starting; gives up quietly otherwise (it may be
/// showing a dialog, which is then already in front).
pub fn activate_running() {
    let class: Vec<u16> = WINDOW_CLASS.encode_utf16().chain(Some(0)).collect();
    for _ in 0..FIND_ATTEMPTS {
        let found = unsafe { FindWindowW(PCWSTR::from_raw(class.as_ptr()), PCWSTR::null()) };
        if let Ok(hwnd) = found {
            if !hwnd.is_invalid() {
                unsafe {
                    if IsIconic(hwnd).as_bool() {
                        let _ = ShowWindow(hwnd, SW_RESTORE);
                    }
                    let _ = SetForegroundWindow(hwnd);
                }
                return;
            }
        }
        thread::sleep(FIND_INTERVAL);
    }
}
