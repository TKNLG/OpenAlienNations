//! OpenAlienNations window host: starts the backend, shows the game in a native window with a
//! web view, and shows the dialogs the backend asks for. See
//! `docs/architecture/desktop-client.md`, sections 4.1, 4.2 and 4.5.

#![cfg_attr(windows, windows_subsystem = "windows")]

#[cfg(windows)]
mod host;

#[cfg(windows)]
fn main() {
    host::run();
}

#[cfg(not(windows))]
fn main() {
    eprintln!(
        "The OpenAlienNations window host runs on Windows only for now. \
         Start the backend directly to play in the browser."
    );
    std::process::exit(1);
}
