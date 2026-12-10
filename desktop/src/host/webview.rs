//! The game window and its WebView2 web view: settings, the initialization script, the page
//! message handler and the navigation guard.

use std::path::PathBuf;

use tao::dpi::{LogicalSize, PhysicalPosition, PhysicalSize};
use tao::event_loop::{EventLoopProxy, EventLoopWindowTarget};
use tao::platform::windows::WindowBuilderExtWindows;
use tao::window::{Window, WindowBuilder};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    GetAvailableCoreWebView2BrowserVersionString, ICoreWebView2NavigationStartingEventArgs,
    ICoreWebView2NavigationStartingEventArgs3, COREWEBVIEW2_NAVIGATION_KIND,
    COREWEBVIEW2_NAVIGATION_KIND_BACK_OR_FORWARD,
};
use webview2_com::{take_pwstr, NavigationStartingEventHandler};
use windows::core::{Interface, PCWSTR, PWSTR};
use wry::{
    NewWindowResponse, PageLoadEvent, WebContext, WebView, WebViewBuilder,
    WebViewBuilderExtWindows, WebViewExtWindows,
};

use oan_host::nav::{self, NavDecision};
use oan_host::protocol;
use oan_host::window_state::{self, Rect, WindowMode};

use super::app::UserEvent;
use super::display;
use super::instance::WINDOW_CLASS;
use super::WINDOW_TITLE;

/// Background of the window and the web view before the page paints (the page's own colour).
const BACKGROUND: (u8, u8, u8, u8) = (13, 13, 20, 255);

/// Smallest inner size of the window, in logical pixels.
const MIN_SIZE: (f64, f64) = (640.0, 400.0);

/// The window with its web view. Fields drop in order: the web view closes before its window.
pub struct Ui {
    pub webview: WebView,
    pub window: Window,
    _context: WebContext,
}

/// What the web view needs to open the page.
pub struct UiConfig {
    /// The launch URL (carries the token; never logged).
    pub url: String,
    pub port: u16,
    pub data_dir: PathBuf,
    pub mode: WindowMode,
    /// Remembered geometry of `window` mode.
    pub geometry: Option<Rect>,
    /// Developer tools, browser shortcuts and the context menu (debug builds, `OAN_DEVTOOLS=1`).
    pub dev: bool,
}

/// The installed WebView2 runtime version, or `None` when there is none.
pub fn runtime_version() -> Option<String> {
    let mut version = PWSTR::null();
    let result = unsafe { GetAvailableCoreWebView2BrowserVersionString(PCWSTR::null(), &mut version) };
    if result.is_err() || version.is_null() {
        return None;
    }
    Some(take_pwstr(version)).filter(|v| !v.is_empty())
}

/// Creates the hidden window and its web view at the launch URL. The caller shows the window.
pub fn create(
    target: &EventLoopWindowTarget<UserEvent>,
    config: UiConfig,
    proxy: EventLoopProxy<UserEvent>,
) -> Result<Ui, String> {
    let window = create_window(target, config.geometry)?;
    if let Err(err) = std::fs::create_dir_all(&config.data_dir) {
        log!("could not create {}: {err}", config.data_dir.display());
    }
    let mut context = WebContext::new(Some(config.data_dir.clone()));
    let port = config.port;

    let ipc_proxy = proxy.clone();
    let window_proxy = proxy.clone();
    let load_proxy = proxy.clone();
    let builder = WebViewBuilder::new_with_web_context(&mut context)
        .with_url(config.url.as_str())
        .with_initialization_script(protocol::initialization_script(config.mode))
        .with_background_color(BACKGROUND)
        .with_autoplay(true)
        .with_devtools(config.dev)
        .with_hotkeys_zoom(false)
        .with_back_forward_navigation_gestures(false)
        .with_browser_accelerator_keys(config.dev)
        .with_default_context_menus(config.dev)
        .with_ipc_handler(move |request| {
            let source = request.uri().to_string();
            if nav::is_app_url(&source, port) {
                let _ = ipc_proxy.send_event(UserEvent::Ipc(request.into_body()));
            } else {
                log!("ignored a page message from {}", nav::without_query(&source));
            }
        })
        .with_new_window_req_handler(move |url, _features| {
            if nav::is_external_http(&url) && !nav::is_app_url(&url, port) {
                let _ = window_proxy.send_event(UserEvent::OpenExternal(url));
            } else {
                log!("blocked a new window for {}", nav::without_query(&url));
            }
            NewWindowResponse::Deny
        })
        .with_on_page_load_handler(move |event, _url| {
            if let PageLoadEvent::Finished = event {
                let _ = load_proxy.send_event(UserEvent::PageLoaded);
            }
        });
    let webview = builder.build(&window).map_err(|e| format!("web view: {e}"))?;
    if let Err(err) = add_navigation_guard(&webview, port, proxy) {
        // Without the guard the page could navigate away; do not run like that.
        return Err(format!("navigation guard: {err}"));
    }
    Ok(Ui { webview, window, _context: context })
}

/// The hidden, framed window at its remembered geometry (or the default size, centred).
fn create_window(target: &EventLoopWindowTarget<UserEvent>, geometry: Option<Rect>) -> Result<Window, String> {
    let monitors: Vec<Rect> = target.available_monitors().map(|m| display::monitor_rect(&m)).collect();
    let fitted = window_state::fit_geometry(geometry, &monitors);
    let mut builder = WindowBuilder::new()
        .with_title(WINDOW_TITLE)
        .with_visible(false)
        .with_background_color(BACKGROUND)
        .with_min_inner_size(LogicalSize::new(MIN_SIZE.0, MIN_SIZE.1))
        .with_window_classname(WINDOW_CLASS)
        // The web view handles drops itself; the toolkit's own drop handler is not needed.
        .with_drag_and_drop(false);
    if let Some(g) = fitted {
        builder = builder
            .with_position(PhysicalPosition::new(g.x, g.y))
            .with_inner_size(PhysicalSize::new(g.width, g.height));
    }
    let window = builder.build(target).map_err(|e| format!("window: {e}"))?;
    if fitted.is_none() {
        display::place_framed(&window, None);
    }
    Ok(window)
}

/// Cancels every main-frame navigation away from the app and back/forward navigations (the
/// mouse's side buttons); external `http`/`https` links open in the system browser instead.
fn add_navigation_guard(
    webview: &WebView,
    port: u16,
    proxy: EventLoopProxy<UserEvent>,
) -> windows::core::Result<()> {
    let handler = NavigationStartingEventHandler::create(Box::new(move |_sender, args| {
        let Some(args) = args else {
            return Ok(());
        };
        let mut uri = PWSTR::null();
        unsafe { args.Uri(&mut uri)? };
        let uri = take_pwstr(uri);
        match nav::decide_navigation(&uri, port, is_back_or_forward(&args)) {
            NavDecision::Allow => {}
            NavDecision::Block => {
                unsafe { args.SetCancel(true)? };
                log!("blocked navigation to {}", nav::without_query(&uri));
            }
            NavDecision::OpenExternal => {
                unsafe { args.SetCancel(true)? };
                let _ = proxy.send_event(UserEvent::OpenExternal(uri));
            }
        }
        Ok(())
    }));
    let mut token = 0i64;
    unsafe { webview.webview().add_NavigationStarting(&handler, &mut token) }
}

/// True for history navigations. Older runtimes without this information give false; the
/// initialization script still cancels the mouse buttons there.
fn is_back_or_forward(args: &ICoreWebView2NavigationStartingEventArgs) -> bool {
    let Ok(args3) = args.cast::<ICoreWebView2NavigationStartingEventArgs3>() else {
        return false;
    };
    let mut kind = COREWEBVIEW2_NAVIGATION_KIND::default();
    unsafe { args3.NavigationKind(&mut kind).is_ok() && kind == COREWEBVIEW2_NAVIGATION_KIND_BACK_OR_FORWARD }
}
