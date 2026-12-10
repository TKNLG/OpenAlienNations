//! Platform-independent parts of the OpenAlienNations window host.
//!
//! Everything here is plain logic without window or operating system calls, so it can be unit
//! tested on any machine. The Windows window host in `src/host/` builds on these modules. The
//! contract between host, backend and page is described in
//! `docs/architecture/desktop-client.md`, section 4.5.

pub mod args;
pub mod layout;
pub mod nav;
pub mod protocol;
pub mod texts;
pub mod window_state;
