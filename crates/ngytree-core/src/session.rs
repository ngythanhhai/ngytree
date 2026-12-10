//! Terminal sessions backed by a pseudo-terminal.
//!
//! The manager knows nothing about Tauri: output and exit are reported through
//! the [`SessionEvents`] trait, which the app implements by emitting events.

use ngytree_shared::{NgyError, Result};
use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

pub type SessionId = u32;

/// Receives what a session produces. Called from background threads.
///
/// Events can arrive before `SessionManager::spawn` returns to its caller, so
/// a consumer must be ready for an id it has not been told about yet.
pub trait SessionEvents: Send + Sync + 'static {
    fn output(&self, id: SessionId, data: &[u8]);
    fn exit(&self, id: SessionId, code: Option<u32>);
}

#[derive(Debug, Clone)]
pub struct SpawnOptions {
    pub cwd: PathBuf,
    pub cols: u16,
    pub rows: u16,
    /// Program to run. Defaults to the user's shell.
    pub program: Option<String>,
    /// Arguments for `program`. Defaults to a login shell flag on Unix.
    pub args: Option<Vec<String>>,
    /// A command line for the user's shell to run first, such as `claude`.
    /// When it ends, an interactive shell takes over, so the session stays.
    /// Only used with the default program on Unix.
    pub command: Option<String>,
}

/// One quoted word for a POSIX shell.
fn shell_quote(word: &str) -> String {
    format!("'{}'", word.replace('\'', "'\\''"))
}

/// Arguments that make `shell` run `command` in a login, interactive shell
/// (so PATH and aliases match a normal terminal), then become a login shell.
pub fn command_args(shell: &str, command: &str) -> Vec<String> {
    vec![
        "-l".into(),
        "-i".into(),
        "-c".into(),
        format!("{command}; exec {} -l", shell_quote(shell)),
    ]
}

/// Each part has its own lock, so a write blocked on a full PTY never holds up
/// other sessions or this session's resize and kill.
struct Session {
    /// Process id of the program the session runs, when the platform reports one.
    pid: Option<u32>,
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
}

type SessionMap = Mutex<HashMap<SessionId, Arc<Session>>>;

pub struct SessionManager {
    sessions: Arc<SessionMap>,
    next_id: AtomicU32,
    events: Arc<dyn SessionEvents>,
}

fn default_program() -> String {
    if cfg!(windows) {
        std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".into())
    } else {
        std::env::var("SHELL")
            .ok()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                if cfg!(target_os = "macos") {
                    "/bin/zsh".into()
                } else {
                    "/bin/sh".into()
                }
            })
    }
}

fn session_err(e: impl std::fmt::Display) -> NgyError {
    NgyError::Session(e.to_string())
}

fn lock<T>(m: &Mutex<T>) -> Result<std::sync::MutexGuard<'_, T>> {
    m.lock().map_err(session_err)
}

impl SessionManager {
    pub fn new(events: Arc<dyn SessionEvents>) -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            next_id: AtomicU32::new(1),
            events,
        }
    }

    fn get(&self, id: SessionId) -> Result<Arc<Session>> {
        lock(&self.sessions)?
            .get(&id)
            .cloned()
            .ok_or_else(|| NgyError::NotFound(format!("No session {id}")))
    }

    pub fn spawn(&self, opts: SpawnOptions) -> Result<SessionId> {
        if !opts.cwd.is_dir() {
            return Err(NgyError::NotFound(format!(
                "{} is not a folder",
                opts.cwd.display()
            )));
        }
        let pair = native_pty_system()
            .openpty(PtySize {
                rows: opts.rows.max(1),
                cols: opts.cols.max(1),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(session_err)?;

        let program = opts.program.clone().unwrap_or_else(default_program);
        let mut cmd = CommandBuilder::new(&program);
        let startup = opts
            .command
            .as_deref()
            .filter(|_| opts.program.is_none() && opts.args.is_none() && !cfg!(windows));
        match &opts.args {
            None if startup.is_some() => {
                cmd.args(command_args(&program, startup.unwrap_or_default()));
            }
            Some(args) => {
                cmd.args(args);
            }
            None if !cfg!(windows) => {
                // A login shell loads the user's PATH, which a Finder-launched app lacks.
                cmd.arg("-l");
            }
            None => {}
        }
        cmd.cwd(&opts.cwd);
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        cmd.env("TERM_PROGRAM", "ngytree");
        if std::env::var_os("LANG").is_none() {
            cmd.env("LANG", "en_US.UTF-8");
        }

        let mut child = pair.slave.spawn_command(cmd).map_err(session_err)?;
        drop(pair.slave);

        // From here on a failure must not leave the child running.
        let setup = (|| -> Result<(Box<dyn Read + Send>, Session)> {
            let reader = pair.master.try_clone_reader().map_err(session_err)?;
            let writer = pair.master.take_writer().map_err(session_err)?;
            let session = Session {
                pid: child.process_id(),
                master: Mutex::new(pair.master),
                writer: Mutex::new(writer),
                killer: Mutex::new(child.clone_killer()),
            };
            Ok((reader, session))
        })();
        let (mut reader, session) = match setup {
            Ok(parts) => parts,
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(e);
            }
        };

        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        lock(&self.sessions)?.insert(id, Arc::new(session));

        let events = Arc::clone(&self.events);
        let sessions = Arc::clone(&self.sessions);
        let started = std::thread::Builder::new()
            .name(format!("session-{id}"))
            .spawn(move || {
                let mut buf = [0u8; 16 * 1024];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => events.output(id, &buf[..n]),
                    }
                }
                let code = child.wait().ok().map(|s| s.exit_code());
                if let Ok(mut map) = sessions.lock() {
                    map.remove(&id);
                }
                events.exit(id, code);
            });
        if let Err(e) = started {
            if let Ok(mut map) = self.sessions.lock()
                && let Some(s) = map.remove(&id)
            {
                // The child moved into the failed closure and is dropped there; stop it too.
                if let Ok(mut killer) = s.killer.lock() {
                    let _ = killer.kill();
                }
            }
            return Err(session_err(e));
        }
        Ok(id)
    }

    pub fn write(&self, id: SessionId, data: &[u8]) -> Result<()> {
        let session = self.get(id)?;
        let mut writer = lock(&session.writer)?;
        writer
            .write_all(data)
            .and_then(|_| writer.flush())
            .map_err(session_err)
    }

    pub fn resize(&self, id: SessionId, cols: u16, rows: u16) -> Result<()> {
        let session = self.get(id)?;
        lock(&session.master)?
            .resize(PtySize {
                rows: rows.max(1),
                cols: cols.max(1),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(session_err)
    }

    /// Terminates the session's process. The exit event still fires once it is gone.
    pub fn kill(&self, id: SessionId) -> Result<()> {
        match self.get(id) {
            Ok(session) => lock(&session.killer)?.kill().map_err(session_err),
            Err(_) => Ok(()),
        }
    }

    /// `(session, pid)` for every running session whose process id is known.
    pub fn pids(&self) -> Vec<(SessionId, u32)> {
        match self.sessions.lock() {
            Ok(map) => map
                .iter()
                .filter_map(|(id, s)| s.pid.map(|pid| (*id, pid)))
                .collect(),
            Err(_) => Vec::new(),
        }
    }

    pub fn kill_all(&self) {
        let all: Vec<Arc<Session>> = match self.sessions.lock() {
            Ok(map) => map.values().cloned().collect(),
            Err(_) => return,
        };
        for session in all {
            if let Ok(mut killer) = session.killer.lock() {
                let _ = killer.kill();
            }
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    struct Collect {
        out: Mutex<Vec<u8>>,
        exit: Mutex<mpsc::Sender<Option<u32>>>,
    }

    impl SessionEvents for Collect {
        fn output(&self, _id: SessionId, data: &[u8]) {
            self.out.lock().unwrap().extend_from_slice(data);
        }
        fn exit(&self, _id: SessionId, code: Option<u32>) {
            let _ = self.exit.lock().unwrap().send(code);
        }
    }

    fn manager() -> (SessionManager, Arc<Collect>, mpsc::Receiver<Option<u32>>) {
        let (tx, rx) = mpsc::channel();
        let events = Arc::new(Collect {
            out: Mutex::new(Vec::new()),
            exit: Mutex::new(tx),
        });
        (SessionManager::new(events.clone()), events, rx)
    }

    fn sh(cwd: PathBuf) -> SpawnOptions {
        SpawnOptions {
            cwd,
            cols: 80,
            rows: 24,
            program: Some("/bin/sh".into()),
            args: Some(vec![]),
            command: None,
        }
    }

    #[test]
    fn runs_commands_in_the_given_folder_and_reports_exit_code() {
        let dir = tempfile::tempdir().unwrap();
        let (m, events, rx) = manager();
        let id = m.spawn(sh(dir.path().to_path_buf())).unwrap();
        m.write(id, b"pwd; echo ngy-$((20+1)); exit 3\n").unwrap();
        let code = rx.recv_timeout(Duration::from_secs(10)).unwrap();
        assert_eq!(code, Some(3));
        let out = String::from_utf8_lossy(&events.out.lock().unwrap()).into_owned();
        assert!(out.contains("ngy-21"), "{out}");
        let name = dir
            .path()
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        assert!(out.contains(&name), "{out}");
        // The finished session is gone.
        assert!(matches!(m.write(id, b"x"), Err(NgyError::NotFound(_))));
    }

    #[test]
    fn kill_ends_a_running_session() {
        let dir = tempfile::tempdir().unwrap();
        let (m, _events, rx) = manager();
        let id = m.spawn(sh(dir.path().to_path_buf())).unwrap();
        assert!(m.pids().iter().any(|(sid, pid)| *sid == id && *pid > 0));
        m.kill(id).unwrap();
        assert!(rx.recv_timeout(Duration::from_secs(10)).is_ok());
    }

    #[test]
    fn resize_changes_the_terminal_size_the_shell_sees() {
        let dir = tempfile::tempdir().unwrap();
        let (m, events, rx) = manager();
        let id = m.spawn(sh(dir.path().to_path_buf())).unwrap();
        m.resize(id, 100, 30).unwrap();
        m.write(id, b"stty size; exit 0\n").unwrap();
        rx.recv_timeout(Duration::from_secs(10)).unwrap();
        let out = String::from_utf8_lossy(&events.out.lock().unwrap()).into_owned();
        assert!(out.contains("30 100"), "{out}");
    }

    #[test]
    fn command_args_run_the_command_then_hand_over_to_the_shell() {
        assert_eq!(
            command_args("/bin/zsh", "claude"),
            vec!["-l", "-i", "-c", "claude; exec '/bin/zsh' -l"]
        );
        assert_eq!(
            command_args("/opt/it's/sh", "x")[3],
            "x; exec '/opt/it'\\''s/sh' -l"
        );
    }

    #[test]
    fn a_startup_command_runs_and_the_session_stays_open() {
        let dir = tempfile::tempdir().unwrap();
        let (m, events, rx) = manager();
        let id = m
            .spawn(SpawnOptions {
                cwd: dir.path().to_path_buf(),
                cols: 80,
                rows: 24,
                program: None,
                args: None,
                command: Some("echo ngy-$((40+2))".into()),
            })
            .unwrap();
        // The shell that takes over still answers.
        m.write(id, b"echo after-$((1+1)); exit 0\n").unwrap();
        rx.recv_timeout(Duration::from_secs(20)).unwrap();
        let out = String::from_utf8_lossy(&events.out.lock().unwrap()).into_owned();
        assert!(out.contains("ngy-42"), "{out}");
        assert!(out.contains("after-2"), "{out}");
    }

    #[test]
    fn spawn_rejects_a_missing_folder() {
        let (m, _e, _rx) = manager();
        let err = m
            .spawn(sh(PathBuf::from("/definitely/not/here")))
            .unwrap_err();
        assert!(matches!(err, NgyError::NotFound(_)));
    }
}
