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
}

struct Session {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

pub struct SessionManager {
    sessions: Arc<Mutex<HashMap<SessionId, Session>>>,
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

impl SessionManager {
    pub fn new(events: Arc<dyn SessionEvents>) -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            next_id: AtomicU32::new(1),
            events,
        }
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
        match &opts.args {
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
        let mut reader = pair.master.try_clone_reader().map_err(session_err)?;
        let writer = pair.master.take_writer().map_err(session_err)?;
        let killer = child.clone_killer();

        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        self.sessions.lock().map_err(session_err)?.insert(
            id,
            Session {
                master: pair.master,
                writer,
                killer,
            },
        );

        let events = Arc::clone(&self.events);
        let sessions = Arc::clone(&self.sessions);
        std::thread::Builder::new()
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
            })
            .map_err(session_err)?;
        Ok(id)
    }

    pub fn write(&self, id: SessionId, data: &[u8]) -> Result<()> {
        let mut map = self.sessions.lock().map_err(session_err)?;
        let s = map
            .get_mut(&id)
            .ok_or_else(|| NgyError::NotFound(format!("No session {id}")))?;
        s.writer
            .write_all(data)
            .and_then(|_| s.writer.flush())
            .map_err(session_err)
    }

    pub fn resize(&self, id: SessionId, cols: u16, rows: u16) -> Result<()> {
        let map = self.sessions.lock().map_err(session_err)?;
        let s = map
            .get(&id)
            .ok_or_else(|| NgyError::NotFound(format!("No session {id}")))?;
        s.master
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
        let mut map = self.sessions.lock().map_err(session_err)?;
        match map.get_mut(&id) {
            Some(s) => s.killer.kill().map_err(session_err),
            None => Ok(()),
        }
    }

    pub fn kill_all(&self) {
        if let Ok(mut map) = self.sessions.lock() {
            for s in map.values_mut() {
                let _ = s.killer.kill();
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
        m.kill(id).unwrap();
        assert!(rx.recv_timeout(Duration::from_secs(10)).is_ok());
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
