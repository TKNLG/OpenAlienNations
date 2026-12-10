//! Window modes and the persisted window state (`window.json`).

use serde_json::{json, Value};

/// How the game window is shown.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WindowMode {
    /// A framed window, maximised.
    Maximized,
    /// A framed window with a remembered size and position.
    Window,
    /// A borderless window covering the current monitor.
    Fullscreen,
}

/// The mode used on the first start and whenever the saved state is missing or unreadable.
pub const DEFAULT_MODE: WindowMode = WindowMode::Maximized;

/// Size of the framed window on its first use, in logical pixels.
pub const DEFAULT_WINDOW_SIZE: (u32, u32) = (1280, 800);

/// Smallest saved window size that is accepted when restoring, in physical pixels.
const MIN_RESTORE_SIZE: (u32, u32) = (320, 200);

/// Largest saved window size that is accepted when restoring, in physical pixels.
const MAX_RESTORE_SIZE: u32 = 32_000;

/// How much of a saved window must lie on a monitor to restore it there, in physical pixels.
const MIN_VISIBLE: (i64, i64) = (100, 50);

impl WindowMode {
    /// The name used in `window.json` and in the page contract.
    pub fn as_str(self) -> &'static str {
        match self {
            WindowMode::Maximized => "maximized",
            WindowMode::Window => "window",
            WindowMode::Fullscreen => "fullscreen",
        }
    }

    /// Parses a mode name; unknown names give `None`.
    pub fn parse(name: &str) -> Option<WindowMode> {
        match name {
            "maximized" => Some(WindowMode::Maximized),
            "window" => Some(WindowMode::Window),
            "fullscreen" => Some(WindowMode::Fullscreen),
            _ => None,
        }
    }
}

/// A rectangle in physical screen pixels. For saved window geometry, `x`/`y` is the outer
/// (frame) position and `width`/`height` the inner (client) size, as the window toolkit uses them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

impl Rect {
    /// Width and height of the overlap with another rectangle (zero when they do not overlap).
    fn overlap(&self, other: &Rect) -> (i64, i64) {
        let left = i64::from(self.x).max(i64::from(other.x));
        let top = i64::from(self.y).max(i64::from(other.y));
        let right = (i64::from(self.x) + i64::from(self.width))
            .min(i64::from(other.x) + i64::from(other.width));
        let bottom = (i64::from(self.y) + i64::from(self.height))
            .min(i64::from(other.y) + i64::from(other.height));
        ((right - left).max(0), (bottom - top).max(0))
    }
}

/// The state kept in `window.json`: the mode and the geometry of the framed window.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct WindowState {
    pub mode: WindowMode,
    /// Last size and position in `window` mode; `None` until that mode has been used.
    pub geometry: Option<Rect>,
}

impl Default for WindowState {
    fn default() -> Self {
        WindowState { mode: DEFAULT_MODE, geometry: None }
    }
}

impl WindowState {
    /// Reads `window.json`. Anything missing or invalid falls back to the defaults, so a broken
    /// file never stops the game from starting.
    pub fn parse(text: &str) -> WindowState {
        let Ok(Value::Object(obj)) = serde_json::from_str::<Value>(text) else {
            return WindowState::default();
        };
        let mode = obj
            .get("mode")
            .and_then(Value::as_str)
            .and_then(WindowMode::parse)
            .unwrap_or(DEFAULT_MODE);
        let int = |key: &str| obj.get(key).and_then(Value::as_i64);
        let geometry = match (int("x"), int("y"), int("width"), int("height")) {
            (Some(x), Some(y), Some(width), Some(height)) => {
                match (i32::try_from(x), i32::try_from(y), u32::try_from(width), u32::try_from(height)) {
                    (Ok(x), Ok(y), Ok(width), Ok(height)) => Some(Rect { x, y, width, height }),
                    _ => None,
                }
            }
            _ => None,
        };
        WindowState { mode, geometry }
    }

    /// Writes the state in the `window.json` format.
    pub fn to_json(&self) -> String {
        let mut value = json!({ "mode": self.mode.as_str() });
        if let Some(g) = self.geometry {
            value["x"] = json!(g.x);
            value["y"] = json!(g.y);
            value["width"] = json!(g.width);
            value["height"] = json!(g.height);
        }
        let mut text = serde_json::to_string_pretty(&value).unwrap_or_default();
        text.push('\n');
        text
    }
}

/// Checks a saved window rectangle against the monitors that are connected now.
///
/// Returns the rectangle to use, shrunk to fit the monitor it mostly lies on and moved down when
/// its title bar would be above that monitor, or `None` when it is implausible or no longer
/// visible (for example because its monitor was disconnected); the caller then centres a window
/// of the default size.
pub fn fit_geometry(saved: Option<Rect>, monitors: &[Rect]) -> Option<Rect> {
    let saved = saved?;
    if saved.width < MIN_RESTORE_SIZE.0
        || saved.height < MIN_RESTORE_SIZE.1
        || saved.width > MAX_RESTORE_SIZE
        || saved.height > MAX_RESTORE_SIZE
    {
        return None;
    }
    let (monitor, (w, h)) = monitors
        .iter()
        .map(|m| (m, saved.overlap(m)))
        .max_by_key(|(_, (w, h))| w * h)?;
    if w < MIN_VISIBLE.0 || h < MIN_VISIBLE.1 {
        return None;
    }
    let mut fitted = saved;
    fitted.width = fitted.width.min(monitor.width);
    fitted.height = fitted.height.min(monitor.height);
    let lowest_top = i64::from(monitor.y) + i64::from(monitor.height) - MIN_VISIBLE.1;
    let top = i64::from(fitted.y).clamp(i64::from(monitor.y), lowest_top.max(i64::from(monitor.y)));
    fitted.y = i32::try_from(top).unwrap_or(monitor.y);
    Some(fitted)
}

/// Size of the framed window on its first use: the default size scaled to the monitor's DPI,
/// but at most 90% of the monitor.
pub fn default_window_size(monitor: Rect, scale_factor: f64) -> (u32, u32) {
    let scale = if scale_factor.is_finite() && scale_factor > 0.0 { scale_factor } else { 1.0 };
    let fit = |logical: u32, available: u32| {
        let wanted = (f64::from(logical) * scale).round();
        let limit = (f64::from(available) * 0.9).floor();
        wanted.min(limit).max(1.0) as u32
    };
    (fit(DEFAULT_WINDOW_SIZE.0, monitor.width), fit(DEFAULT_WINDOW_SIZE.1, monitor.height))
}

/// Top-left position that centres a window of the given outer size on a monitor.
pub fn centered(monitor: Rect, width: u32, height: u32) -> (i32, i32) {
    let offset = |available: u32, size: u32| (i64::from(available) - i64::from(size)) / 2;
    let x = i64::from(monitor.x) + offset(monitor.width, width);
    let y = i64::from(monitor.y) + offset(monitor.height, height).max(0);
    (i32::try_from(x).unwrap_or(monitor.x), i32::try_from(y).unwrap_or(monitor.y))
}

#[cfg(test)]
mod tests {
    use super::*;

    const FULL_HD: Rect = Rect { x: 0, y: 0, width: 1920, height: 1080 };

    #[test]
    fn mode_names_round_trip() {
        for mode in [WindowMode::Maximized, WindowMode::Window, WindowMode::Fullscreen] {
            assert_eq!(WindowMode::parse(mode.as_str()), Some(mode));
        }
        assert_eq!(WindowMode::parse("Maximized"), None);
        assert_eq!(WindowMode::parse(""), None);
    }

    #[test]
    fn default_mode_is_maximized() {
        assert_eq!(DEFAULT_MODE, WindowMode::Maximized);
        assert_eq!(WindowState::default().mode, WindowMode::Maximized);
    }

    #[test]
    fn parses_a_complete_file() {
        let state = WindowState::parse(r#"{"mode":"window","x":-8,"y":20,"width":1280,"height":800}"#);
        assert_eq!(state.mode, WindowMode::Window);
        assert_eq!(state.geometry, Some(Rect { x: -8, y: 20, width: 1280, height: 800 }));
    }

    #[test]
    fn missing_or_corrupt_files_give_defaults() {
        for text in ["", "null", "[]", "{", "not json", "{\"mode\":42}", "\u{feff}"] {
            assert_eq!(WindowState::parse(text), WindowState::default(), "{text:?}");
        }
    }

    #[test]
    fn unknown_mode_keeps_geometry() {
        let state = WindowState::parse(r#"{"mode":"tiny","x":1,"y":2,"width":800,"height":600}"#);
        assert_eq!(state.mode, DEFAULT_MODE);
        assert_eq!(state.geometry, Some(Rect { x: 1, y: 2, width: 800, height: 600 }));
    }

    #[test]
    fn invalid_geometry_is_dropped() {
        let cases = [
            r#"{"mode":"window","x":1,"y":2,"width":800}"#,
            r#"{"mode":"window","x":1,"y":2,"width":-800,"height":600}"#,
            r#"{"mode":"window","x":1.5,"y":2,"width":800,"height":600}"#,
            r#"{"mode":"window","x":"1","y":2,"width":800,"height":600}"#,
            r#"{"mode":"window","x":99999999999,"y":2,"width":800,"height":600}"#,
        ];
        for text in cases {
            let state = WindowState::parse(text);
            assert_eq!(state.mode, WindowMode::Window, "{text}");
            assert_eq!(state.geometry, None, "{text}");
        }
    }

    #[test]
    fn json_round_trip() {
        let state = WindowState {
            mode: WindowMode::Fullscreen,
            geometry: Some(Rect { x: 100, y: -5, width: 1024, height: 700 }),
        };
        assert_eq!(WindowState::parse(&state.to_json()), state);
        let bare = WindowState { mode: WindowMode::Window, geometry: None };
        assert_eq!(WindowState::parse(&bare.to_json()), bare);
        assert!(!bare.to_json().contains("width"));
    }

    #[test]
    fn visible_geometry_is_kept() {
        let saved = Rect { x: 200, y: 100, width: 1280, height: 800 };
        assert_eq!(fit_geometry(Some(saved), &[FULL_HD]), Some(saved));
    }

    #[test]
    fn geometry_on_a_missing_monitor_is_dropped() {
        let on_second = Rect { x: 2200, y: 100, width: 1280, height: 800 };
        assert_eq!(fit_geometry(Some(on_second), &[FULL_HD]), None);
        let second = Rect { x: 1920, y: 0, width: 2560, height: 1440 };
        assert_eq!(fit_geometry(Some(on_second), &[FULL_HD, second]), Some(on_second));
    }

    #[test]
    fn barely_visible_geometry_is_dropped() {
        let corner = Rect { x: 1900, y: 1060, width: 800, height: 600 };
        assert_eq!(fit_geometry(Some(corner), &[FULL_HD]), None);
    }

    #[test]
    fn implausible_sizes_are_dropped() {
        let tiny = Rect { x: 0, y: 0, width: 10, height: 10 };
        assert_eq!(fit_geometry(Some(tiny), &[FULL_HD]), None);
        let huge = Rect { x: 0, y: 0, width: 100_000, height: 800 };
        assert_eq!(fit_geometry(Some(huge), &[FULL_HD]), None);
        assert_eq!(fit_geometry(None, &[FULL_HD]), None);
        assert_eq!(fit_geometry(Some(Rect { x: 0, y: 0, width: 800, height: 600 }), &[]), None);
    }

    #[test]
    fn oversized_geometry_shrinks_and_title_bar_stays_reachable() {
        let saved = Rect { x: -50, y: -300, width: 3000, height: 2000 };
        let fitted = fit_geometry(Some(saved), &[FULL_HD]).unwrap();
        assert_eq!(fitted, Rect { x: -50, y: 0, width: 1920, height: 1080 });
    }

    #[test]
    fn default_size_scales_and_fits() {
        assert_eq!(default_window_size(FULL_HD, 1.0), (1280, 800));
        assert_eq!(default_window_size(Rect { x: 0, y: 0, width: 3840, height: 2160 }, 1.5), (1920, 1200));
        assert_eq!(default_window_size(Rect { x: 0, y: 0, width: 1366, height: 768 }, 1.0), (1229, 691));
        assert_eq!(default_window_size(FULL_HD, f64::NAN), (1280, 800));
    }

    #[test]
    fn centring() {
        assert_eq!(centered(FULL_HD, 1280, 800), (320, 140));
        let right = Rect { x: 1920, y: -200, width: 1280, height: 1024 };
        assert_eq!(centered(right, 1000, 800), (2060, -88));
        assert_eq!(centered(FULL_HD, 2000, 1200), (-40, 0));
    }
}
