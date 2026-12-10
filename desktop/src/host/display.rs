//! Applying the window modes (`maximized`, `window`, `fullscreen`) to the game window and
//! reading back the geometry of the framed window.

use tao::dpi::{PhysicalPosition, PhysicalSize};
use tao::monitor::MonitorHandle;
use tao::platform::windows::WindowExtWindows;
use tao::window::{Fullscreen, Window};
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::IsZoomed;

use oan_host::window_state::{self, Rect, WindowMode};

/// A monitor's rectangle in physical pixels.
pub fn monitor_rect(monitor: &MonitorHandle) -> Rect {
    let pos = monitor.position();
    let size = monitor.size();
    Rect { x: pos.x, y: pos.y, width: size.width, height: size.height }
}

/// True when Windows itself shows the window maximised. Used to follow the user's own
/// maximise and restore: the toolkit's flag is only updated after the `Moved` event of a
/// restore and is cleared by minimising, so it lags behind there.
pub fn is_zoomed(window: &Window) -> bool {
    unsafe { IsZoomed(HWND(window.hwnd() as _)).as_bool() }
}

/// The geometry to remember for `window` mode: outer position and inner size. `None` while the
/// window is minimised, maximised or fullscreen, when the numbers do not describe it.
pub fn framed_geometry(window: &Window) -> Option<Rect> {
    if window.is_minimized() || is_zoomed(window) || window.fullscreen().is_some() {
        return None;
    }
    let pos = window.outer_position().ok()?;
    let size = window.inner_size();
    if size.width == 0 || size.height == 0 {
        return None;
    }
    Some(Rect { x: pos.x, y: pos.y, width: size.width, height: size.height })
}

/// Gives the framed window its remembered geometry, or the default size centred on the
/// current monitor when there is none or it no longer fits the connected monitors.
pub fn place_framed(window: &Window, saved: Option<Rect>) {
    let monitors: Vec<Rect> = window.available_monitors().map(|m| monitor_rect(&m)).collect();
    if let Some(g) = window_state::fit_geometry(saved, &monitors) {
        window.set_inner_size(PhysicalSize::new(g.width, g.height));
        window.set_outer_position(PhysicalPosition::new(g.x, g.y));
        return;
    }
    let Some(monitor) = window.current_monitor().or_else(|| window.primary_monitor()) else {
        return;
    };
    let rect = monitor_rect(&monitor);
    let (width, height) = window_state::default_window_size(rect, monitor.scale_factor());
    window.set_inner_size(PhysicalSize::new(width, height));
    let outer = window.outer_size();
    let (x, y) = window_state::centered(rect, outer.width, outer.height);
    window.set_outer_position(PhysicalPosition::new(x, y));
}

/// Shows the (hidden, framed) window and then switches it to its mode. Maximising and going
/// fullscreen happen after showing because hidden windows do not take them reliably.
pub fn show(window: &Window, mode: WindowMode) {
    window.set_visible(true);
    match mode {
        WindowMode::Maximized => window.set_maximized(true),
        WindowMode::Fullscreen => enter_fullscreen(window),
        WindowMode::Window => {}
    }
    window.set_focus();
}

/// Switches a visible window to another mode. `saved` is the geometry for `window` mode.
pub fn apply(window: &Window, mode: WindowMode, saved: Option<Rect>) {
    match mode {
        WindowMode::Fullscreen => enter_fullscreen(window),
        WindowMode::Maximized => {
            if window.fullscreen().is_some() {
                window.set_fullscreen(None);
            }
            window.set_maximized(true);
        }
        WindowMode::Window => {
            if window.fullscreen().is_some() {
                window.set_fullscreen(None);
            }
            if window.is_maximized() {
                window.set_maximized(false);
            }
            place_framed(window, saved);
        }
    }
}

/// Borderless fullscreen on the monitor the window is on. A maximised window is restored first
/// so that leaving fullscreen returns to a plain framed window; the caller maximises it again
/// when needed.
fn enter_fullscreen(window: &Window) {
    let monitor = window.current_monitor();
    if window.is_maximized() {
        window.set_maximized(false);
    }
    window.set_fullscreen(Some(Fullscreen::Borderless(monitor)));
}
