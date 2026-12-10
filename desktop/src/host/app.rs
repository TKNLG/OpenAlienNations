//! The host's state and its event handling: backend events, page messages, window events,
//! window modes and the orderly exit.

use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;
use std::time::Duration;

use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopProxy, EventLoopWindowTarget};
use tao::window::Window;

use oan_host::nav;
use oan_host::protocol::{self, Event as BackendEvent, NeedGame, PageMessage, Ready};
use oan_host::texts::{fill, Texts};
use oan_host::window_state::{WindowMode, WindowState, DEFAULT_MODE};

use super::backend::{Backend, BackendMsg};
use super::dialogs::{self, Level};
use super::display;
use super::paths::Paths;
use super::webview::{self, Ui, UiConfig};

/// Microsoft's download page for the WebView2 runtime.
const WEBVIEW2_DOWNLOAD: &str = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";

/// How long the backend gets to exit after `{"quit":true}`.
const BACKEND_EXIT_WAIT: Duration = Duration::from_secs(2);

/// Events sent to the event loop from other threads and from web view callbacks.
#[derive(Debug)]
pub enum UserEvent {
    Backend(BackendMsg),
    /// A raw message posted by the page (already checked to come from the app's origin).
    Ipc(String),
    /// The page finished loading.
    PageLoaded,
    /// A link to open in the system browser.
    OpenExternal(String),
}

pub struct App {
    paths: Paths,
    backend: Backend,
    proxy: EventLoopProxy<UserEvent>,
    /// Dialog texts: English until `OAN_READY` brings the player's language.
    texts: Texts,
    state: WindowState,
    /// The mode `toggleFullscreen` returns to.
    last_framed: WindowMode,
    /// The page reported a running game: ask before closing.
    in_game: bool,
    /// The window and web view, once the backend is ready.
    ui: Option<Ui>,
    dev: bool,
    /// Set as soon as the host starts to exit, so that later events do nothing.
    exiting: bool,
    /// Set when everything is shut down; the event loop then ends with this code.
    exit_code: Option<i32>,
}

impl App {
    pub fn new(paths: Paths, backend: Backend, proxy: EventLoopProxy<UserEvent>) -> App {
        let state = load_window_state(&paths.window_json());
        let last_framed = if state.mode == WindowMode::Fullscreen { DEFAULT_MODE } else { state.mode };
        let dev = cfg!(debug_assertions) || std::env::var_os("OAN_DEVTOOLS").is_some_and(|v| v == "1");
        if dev {
            log!("developer tools enabled");
        }
        App {
            paths,
            backend,
            proxy,
            texts: Texts::new(),
            state,
            last_framed,
            in_game: false,
            ui: None,
            dev,
            exiting: false,
            exit_code: None,
        }
    }

    /// The event loop callback.
    pub fn handle(
        &mut self,
        event: Event<UserEvent>,
        target: &EventLoopWindowTarget<UserEvent>,
        control_flow: &mut ControlFlow,
    ) {
        match event {
            Event::UserEvent(event) => self.on_user_event(event, target),
            Event::WindowEvent { event, .. } => self.on_window_event(event),
            _ => {}
        }
        *control_flow = match self.exit_code {
            Some(code) => ControlFlow::ExitWithCode(code),
            None => ControlFlow::Wait,
        };
    }

    fn on_user_event(&mut self, event: UserEvent, target: &EventLoopWindowTarget<UserEvent>) {
        if self.exiting {
            return;
        }
        match event {
            UserEvent::Backend(BackendMsg::Event(BackendEvent::Ready(ready))) => self.on_ready(ready, target),
            UserEvent::Backend(BackendMsg::Event(BackendEvent::NeedGame(need))) => self.on_need_game(need),
            UserEvent::Backend(BackendMsg::Event(BackendEvent::Fatal(message))) => {
                log!("backend reported a fatal error: {}", nav::redact_tokens(&message));
                self.fail((!message.is_empty()).then_some(message));
            }
            UserEvent::Backend(BackendMsg::BadReady) => {
                log!("the backend's ready line could not be used (payload withheld)");
                self.fail(None);
            }
            UserEvent::Backend(BackendMsg::StdoutClosed) => self.on_backend_gone(),
            UserEvent::Ipc(text) => self.on_page_message(&text),
            UserEvent::PageLoaded => self.push_display(),
            UserEvent::OpenExternal(url) => open_external(&url),
        }
    }

    fn on_window_event(&mut self, event: WindowEvent) {
        if self.exiting {
            return;
        }
        match event {
            WindowEvent::CloseRequested => {
                if self.in_game && !self.ask(Level::Warning, "closeInGame") {
                    return;
                }
                log!("window closed");
                self.exit(0);
            }
            WindowEvent::Moved(_) | WindowEvent::Resized(_) => self.track_window(),
            _ => {}
        }
    }

    // --- backend events ---------------------------------------------------------------------

    fn on_ready(&mut self, ready: Ready, target: &EventLoopWindowTarget<UserEvent>) {
        if self.ui.is_some() {
            log!("ignored a second ready event");
            return;
        }
        // Never log `ready.url`: it carries the token.
        log!("backend ready on port {} (backend version {})", ready.port, ready.version);
        self.texts.merge(ready.texts);

        match webview::runtime_version() {
            Some(version) => log!("WebView2 runtime {version}"),
            None => {
                log!("WebView2 runtime not found");
                if self.ask(Level::Warning, "webview2Missing") && !dialogs::open_url(WEBVIEW2_DOWNLOAD) {
                    log!("could not open the WebView2 download page");
                }
                self.exit(1);
                return;
            }
        }

        let config = UiConfig {
            url: ready.url,
            port: ready.port,
            data_dir: self.paths.webview_dir.clone(),
            mode: self.state.mode,
            geometry: self.state.geometry,
            dev: self.dev,
        };
        match webview::create(target, config, self.proxy.clone()) {
            Ok(ui) => {
                display::show(&ui.window, self.state.mode);
                log!("window open, mode {}", self.state.mode.as_str());
                self.ui = Some(ui);
            }
            Err(err) => {
                log!("could not create the game window: {err}");
                self.fail(Some(format!("The game window could not be created.\n\n{err}")));
            }
        }
    }

    /// Asks for the game folder as the contract describes and answers on the backend's stdin.
    /// The backend asks again (with `invalid`) when the folder does not work.
    fn on_need_game(&mut self, need: NeedGame) {
        log!(
            "backend needs the game folder ({} detected{})",
            need.detected.len(),
            need.invalid.as_deref().map(|f| format!(", not usable: {f}")).unwrap_or_default()
        );
        let texts = need.texts;
        let title = texts.get("title");
        let owner = self.owner();
        if let Some(invalid) = &need.invalid {
            dialogs::message(owner, Level::Warning, title, &fill(texts.get("invalidFolder"), &[invalid]));
        }
        let mut answer = None;
        if let Some(folder) = protocol::first_candidate(&need.detected, need.invalid.as_deref()) {
            if dialogs::ask(owner, Level::Info, title, &fill(texts.get("useFolder"), &[folder])) {
                answer = Some(folder.to_owned());
            }
        }
        if answer.is_none() && dialogs::confirm(owner, title, texts.get("pickFolder")) {
            let start = need.invalid.as_deref().map(PathBuf::from);
            answer = dialogs::pick_folder(owner, title, start.as_deref())
                .map(|path| path.to_string_lossy().into_owned());
        }
        match answer {
            Some(folder) => {
                log!("game folder chosen: {folder}");
                self.backend.send(&protocol::answer_game(&folder));
            }
            None => {
                log!("no game folder chosen, quitting");
                self.exit(0);
            }
        }
    }

    fn on_backend_gone(&mut self) {
        match self.backend.wait(Duration::from_secs(1)) {
            Some(status) => log!("backend exited unexpectedly ({status})"),
            None => log!("backend output ended unexpectedly"),
        }
        self.fail(None);
    }

    // --- page messages ----------------------------------------------------------------------

    fn on_page_message(&mut self, text: &str) {
        let Some(message) = protocol::parse_page_message(text) else {
            log!("ignored an unknown page message ({} bytes)", text.len());
            return;
        };
        match message {
            PageMessage::Display(mode) => self.change_mode(mode),
            PageMessage::ToggleFullscreen => {
                let mode = if self.state.mode == WindowMode::Fullscreen {
                    self.last_framed
                } else {
                    WindowMode::Fullscreen
                };
                self.change_mode(mode);
            }
            PageMessage::InGame(on) => {
                if on != self.in_game {
                    log!("page: game {}", if on { "running" } else { "ended" });
                }
                self.in_game = on;
            }
            PageMessage::Quit => {
                log!("page: quit");
                self.exit(0);
            }
            PageMessage::Open(url) => open_external(&url),
        }
    }

    // --- window modes -----------------------------------------------------------------------

    /// Switches the window to `mode` (page message or key), remembers and reports it.
    fn change_mode(&mut self, mode: WindowMode) {
        let Some(ui) = &self.ui else {
            return;
        };
        if mode != self.state.mode {
            if self.state.mode == WindowMode::Window {
                self.state.geometry = display::framed_geometry(&ui.window).or(self.state.geometry);
            }
            display::apply(&ui.window, mode, self.state.geometry);
            log!("display mode {}", mode.as_str());
            self.set_mode(mode);
        }
        self.push_display();
    }

    /// Follows the user's own maximise and restore (title bar, Windows shortcuts) and remembers
    /// the framed window's geometry.
    fn track_window(&mut self) {
        let Some(ui) = &self.ui else {
            return;
        };
        let window = &ui.window;
        if window.is_minimized() || window.fullscreen().is_some() {
            return;
        }
        match self.state.mode {
            WindowMode::Window if display::is_zoomed(window) => {
                log!("window maximised by the user");
                self.set_mode(WindowMode::Maximized);
                self.push_display();
            }
            WindowMode::Window => {
                if let Some(geometry) = display::framed_geometry(window) {
                    self.state.geometry = Some(geometry);
                }
            }
            WindowMode::Maximized if !display::is_zoomed(window) => {
                log!("window restored by the user");
                self.state.geometry = display::framed_geometry(window).or(self.state.geometry);
                self.set_mode(WindowMode::Window);
                self.push_display();
            }
            _ => {}
        }
    }

    fn set_mode(&mut self, mode: WindowMode) {
        self.state.mode = mode;
        if mode != WindowMode::Fullscreen {
            self.last_framed = mode;
        }
        self.save_window_state();
    }

    /// Tells the page the current mode.
    fn push_display(&self) {
        if let Some(ui) = &self.ui {
            if let Err(err) = ui.webview.evaluate_script(&protocol::display_update_script(self.state.mode)) {
                log!("could not update the page's display mode: {err}");
            }
        }
    }

    /// Writes `window.json` (geometry only changes while in `window` mode).
    fn save_window_state(&mut self) {
        let Some(ui) = &self.ui else {
            return;
        };
        if self.state.mode == WindowMode::Window {
            if let Some(geometry) = display::framed_geometry(&ui.window) {
                self.state.geometry = Some(geometry);
            }
        }
        let path = self.paths.window_json();
        let result = fs::create_dir_all(&self.paths.storage_dir).and_then(|()| {
            let temp = path.with_extension("json.tmp");
            fs::write(&temp, self.state.to_json())?;
            fs::rename(&temp, &path)
        });
        if let Err(err) = result {
            log!("could not save {}: {err}", path.display());
        }
    }

    // --- exit ---------------------------------------------------------------------------------

    /// Shows a failure (the backend's message, else the general text with the log folder),
    /// offers to open the log folder, and exits.
    fn fail(&mut self, message: Option<String>) {
        if self.exiting {
            return;
        }
        self.exiting = true;
        let log_dir = self.paths.log_dir.display().to_string();
        let text = message.unwrap_or_else(|| fill(self.texts.get("backendFailed"), &[&log_dir]));
        let question = format!("{text}\n\n{}", self.texts.get("openLogFolder"));
        if dialogs::ask(self.owner(), Level::Error, self.texts.get("title"), &question)
            && !dialogs::open_folder(&self.paths.log_dir)
        {
            log!("could not open the log folder");
        }
        self.finish(1);
    }

    /// Exits normally: saves the window state, closes the window and stops the backend.
    fn exit(&mut self, code: i32) {
        if self.exiting {
            return;
        }
        self.exiting = true;
        self.finish(code);
    }

    fn finish(&mut self, code: i32) {
        self.save_window_state();
        if let Some(ui) = self.ui.take() {
            ui.window.set_visible(false);
            drop(ui);
        }
        match self.backend.stop(BACKEND_EXIT_WAIT) {
            Some(status) => log!("backend exited ({status})"),
            None => log!("backend could not be stopped; the job object ends it with the host"),
        }
        log!("host exits with code {code}");
        self.exit_code = Some(code);
    }

    // --- helpers ------------------------------------------------------------------------------

    fn owner(&self) -> Option<&Window> {
        self.ui.as_ref().map(|ui| &ui.window)
    }

    /// A Yes/No question with one of the host's texts.
    fn ask(&self, level: Level, key: &str) -> bool {
        dialogs::ask(self.owner(), level, self.texts.get("title"), self.texts.get(key))
    }
}

/// Opens an external `http`/`https` link in the system browser; anything else is refused.
fn open_external(url: &str) {
    if !nav::is_external_http(url) {
        log!("refused to open a link that is not http/https");
        return;
    }
    log!("opening {} in the system browser", nav::without_query(url));
    if !dialogs::open_url(url) {
        log!("the system browser could not be started");
    }
}

/// Reads `window.json`; a missing or unreadable file gives the defaults.
fn load_window_state(path: &std::path::Path) -> WindowState {
    match fs::read_to_string(path) {
        Ok(text) => WindowState::parse(&text),
        Err(err) if err.kind() == ErrorKind::NotFound => WindowState::default(),
        Err(err) => {
            log!("could not read {}: {err}", path.display());
            WindowState::default()
        }
    }
}
