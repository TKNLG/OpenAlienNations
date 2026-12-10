//! The Windows window host: start-up order and the event loop.

/// Writes one line to the host log, like `format!`.
macro_rules! log {
    ($($arg:tt)*) => {
        $crate::host::logfile::write(&format!($($arg)*))
    };
}

mod app;
mod backend;
mod dialogs;
mod display;
mod instance;
mod logfile;
mod paths;
mod webview;

use tao::event_loop::EventLoopBuilder;
use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};

use oan_host::{args, layout};

use app::{App, UserEvent};
use backend::Backend;
use paths::Paths;

/// Window title (also the dialog title until the backend sends the translated one).
pub const WINDOW_TITLE: &str = "OpenAlienNations";

/// Starts the host. Returns only when the host exits before its event loop runs.
pub fn run() {
    let host_args = args::parse(std::env::args_os().skip(1));

    // The dialogs, the shell and the web view all need COM on this thread (single-threaded
    // apartment, as the window toolkit and WebView2 expect). A failure here shows up later.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
    }

    // Before the log is opened: a second start must not rotate the running instance's log.
    if !host_args.multi && !instance::claim() {
        instance::activate_running();
        return;
    }

    let paths = Paths::detect();
    logfile::init(&paths.log_dir, host_args.multi.then(std::process::id));
    logfile::install_panic_hook(paths.log_dir.clone());
    log_start(&paths, &host_args);

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    if !paths.backend.is_file() {
        log!("backend not found: {}", paths.backend.display());
        let text = format!(
            "The game server was not found. It is expected here:\n{}\n\n\
             Please unpack the complete download, including the {} folder, and start the game again.",
            paths.backend.display(),
            layout::APP_FOLDER
        );
        dialogs::error(None, WINDOW_TITLE, &text);
        std::process::exit(1);
    }

    let backend_args = args::backend_args(&paths.host_dir, &host_args);
    log!("starting backend: {} {}", paths.backend.display(), args::display(&backend_args));
    let backend_proxy = proxy.clone();
    let sink = move |msg| {
        // Fails only when the event loop is already gone, which is fine.
        let _ = backend_proxy.send_event(UserEvent::Backend(msg));
    };
    let backend = match Backend::spawn(&paths.backend, &backend_args, sink) {
        Ok(backend) => backend,
        Err(err) => {
            log!("could not start the backend: {err}");
            let text = format!(
                "The game server could not be started:\n{}\n\n{err}\n\nThe log files are in:\n{}",
                paths.backend.display(),
                paths.log_dir.display()
            );
            dialogs::error(None, WINDOW_TITLE, &text);
            std::process::exit(1);
        }
    };
    log!("backend started, process id {}", backend.pid());

    let mut app = App::new(paths, backend, proxy);
    event_loop.run(move |event, target, control_flow| app.handle(event, target, control_flow));
}

/// The first lines of the log: versions, folders and arguments (never the launch token).
fn log_start(paths: &Paths, host_args: &args::HostArgs) {
    let os = windows_version::OsVersion::current();
    log!(
        "OpenAlienNations host {} starting (Windows {}.{}.{}, process id {})",
        env!("CARGO_PKG_VERSION"),
        os.major,
        os.minor,
        os.build,
        std::process::id()
    );
    log!("host folder: {}", paths.host_dir.display());
    log!(
        "storage folder: {}{}",
        paths.storage_dir.display(),
        if paths.portable { " (portable)" } else { "" }
    );
    log!("web view data folder: {}", paths.webview_dir.display());
    if std::env::var_os(layout::BACKEND_ENV).is_some() {
        log!("backend path overridden by {}", layout::BACKEND_ENV);
    }
    if host_args.multi {
        log!("--multi: more than one instance allowed");
    }
    if !host_args.ignored.is_empty() {
        log!("ignored arguments: {}", args::display(&host_args.ignored));
    }
    if !host_args.passthrough.is_empty() {
        log!("arguments for the backend: {}", args::display(&host_args.passthrough));
    }
}
