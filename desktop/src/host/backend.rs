//! The backend process: started without a console inside a job object (so it ends with the
//! host, even after a crash), with reader threads for its stdout and stderr and JSON answer
//! lines on its stdin.

use std::ffi::OsString;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Child, ChildStdin, Command, ExitStatus, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
    SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};
use windows::Win32::System::Threading::CREATE_NO_WINDOW;

use oan_host::nav::redact_tokens;
use oan_host::protocol::{self, Event, Line};

/// What the stdout reader reports to the event loop.
#[derive(Debug)]
pub enum BackendMsg {
    Event(Event),
    /// An `OAN_READY` line that could not be used (its payload is not logged).
    BadReady,
    /// The backend's stdout ended: it exited or crashed.
    StdoutClosed,
}

/// The running backend.
pub struct Backend {
    child: Child,
    stdin: Option<ChildStdin>,
    /// Closing the job kills the backend. Kept until the host ends.
    _job: Option<Job>,
}

impl Backend {
    /// Starts the backend and its reader threads. `sink` receives the stdout events.
    pub fn spawn(
        path: &Path,
        args: &[OsString],
        sink: impl Fn(BackendMsg) + Send + 'static,
    ) -> io::Result<Backend> {
        let job = match Job::create() {
            Ok(job) => Some(job),
            Err(err) => {
                log!("could not create the job object, the backend may outlive a crash: {err}");
                None
            }
        };
        let mut command = Command::new(path);
        command
            .args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .creation_flags(CREATE_NO_WINDOW.0);
        if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty()) {
            command.current_dir(dir);
        }
        let mut child = command.spawn()?;
        // The process runs for a moment before it joins the job. It starts no processes of
        // its own that early, so nothing escapes the job in that window.
        if let Some(job) = &job {
            if let Err(err) = job.assign(&child) {
                log!("could not put the backend into the job object: {err}");
            }
        }
        let stdin = child.stdin.take();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let readers = (|| {
            if let Some(out) = stdout {
                thread::Builder::new()
                    .name("backend-stdout".into())
                    .spawn(move || read_stdout(out, sink))?;
            }
            if let Some(err) = stderr {
                thread::Builder::new()
                    .name("backend-stderr".into())
                    .spawn(move || read_stderr(err))?;
            }
            io::Result::Ok(())
        })();
        if let Err(err) = readers {
            let _ = child.kill();
            return Err(err);
        }
        Ok(Backend { child, stdin, _job: job })
    }

    pub fn pid(&self) -> u32 {
        self.child.id()
    }

    /// Sends one JSON line on the backend's stdin.
    pub fn send(&mut self, line: &str) -> bool {
        let Some(stdin) = self.stdin.as_mut() else {
            return false;
        };
        let result = stdin
            .write_all(line.as_bytes())
            .and_then(|()| stdin.write_all(b"\n"))
            .and_then(|()| stdin.flush());
        match result {
            Ok(()) => true,
            Err(err) => {
                log!("could not write to the backend: {err}");
                false
            }
        }
    }

    /// Asks the backend to quit, closes its stdin and waits up to `timeout`; kills it after that.
    pub fn stop(&mut self, timeout: Duration) -> Option<ExitStatus> {
        if let Ok(Some(status)) = self.child.try_wait() {
            self.stdin = None;
            return Some(status);
        }
        if self.stdin.is_some() {
            self.send(&protocol::answer_quit());
        }
        self.stdin = None;
        if let Some(status) = self.wait(timeout) {
            return Some(status);
        }
        log!("backend did not exit within {} ms, stopping it", timeout.as_millis());
        let _ = self.child.kill();
        self.wait(Duration::from_millis(500))
    }

    /// Waits up to `timeout` for the backend to exit.
    pub fn wait(&mut self, timeout: Duration) -> Option<ExitStatus> {
        let deadline = Instant::now() + timeout;
        loop {
            match self.child.try_wait() {
                Ok(Some(status)) => return Some(status),
                Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(20)),
                _ => return None,
            }
        }
    }
}

/// Reads stdout line by line: events go to `sink`, everything else to the log.
fn read_stdout(out: impl Read, sink: impl Fn(BackendMsg)) {
    for_each_line(out, "stdout", |line| match protocol::classify(line) {
        Line::Event(event) => sink(BackendMsg::Event(event)),
        Line::BadReady => sink(BackendMsg::BadReady),
        Line::Log(text) => log_backend_line("backend", &text),
    });
    sink(BackendMsg::StdoutClosed);
}

/// Reads stderr line by line into the log.
fn read_stderr(err: impl Read) {
    for_each_line(err, "stderr", |line| log_backend_line("backend stderr", line));
}

fn log_backend_line(prefix: &str, line: &str) {
    if protocol::is_secret_line(line) {
        log!("{prefix}: (line withheld)");
    } else if !line.trim().is_empty() {
        log!("{prefix}: {}", redact_tokens(line));
    }
}

/// Calls `handle` for each line until the stream ends. Invalid UTF-8 is replaced rather than
/// ending the stream; line ends (`\n` or `\r\n`) are removed.
fn for_each_line(stream: impl Read, name: &str, mut handle: impl FnMut(&str)) {
    let mut reader = BufReader::new(stream);
    let mut buf = Vec::new();
    loop {
        buf.clear();
        match reader.read_until(b'\n', &mut buf) {
            Ok(0) => break,
            Ok(_) => {
                let line = String::from_utf8_lossy(&buf);
                handle(line.trim_end_matches(['\n', '\r']));
            }
            Err(err) if err.kind() == io::ErrorKind::Interrupted => {}
            Err(err) => {
                log!("reading the backend's {name} failed: {err}");
                break;
            }
        }
    }
}

/// A job object that kills its processes when its last handle closes.
struct Job(HANDLE);

impl Job {
    fn create() -> windows::core::Result<Job> {
        unsafe {
            // No security attributes: the handle is not inherited by the backend.
            let handle = CreateJobObjectW(None, None)?;
            let job = Job(handle);
            let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(
                job.0,
                JobObjectExtendedLimitInformation,
                &limits as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )?;
            Ok(job)
        }
    }

    fn assign(&self, child: &Child) -> windows::core::Result<()> {
        unsafe { AssignProcessToJobObject(self.0, HANDLE(child.as_raw_handle())) }
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}
