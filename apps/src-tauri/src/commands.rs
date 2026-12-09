//! Tauri commands. Thin glue over `ngytree-core`: no logic lives here.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as B64;
use ngytree_core::encoding::{ENCODINGS, EncodingInfo, FileContent};
use ngytree_core::fs::{self as ngyfs, DirEntryInfo, EntryKind};
use ngytree_core::git::{self, GitStatus};
use ngytree_core::session::{SessionEvents, SessionId, SessionManager, SpawnOptions};
use ngytree_core::{NgyError, Result};
use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, State};

/// Runs blocking work (filesystem, git) off the async runtime's worker threads.
async fn blocking<T, F>(f: F) -> Result<T>
where
    F: FnOnce() -> Result<T> + Send + 'static,
    T: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| NgyError::Io(e.to_string()))?
}

#[derive(Clone, Serialize)]
struct OutputPayload {
    id: SessionId,
    /// Base64 of the raw bytes, so multi-byte characters split across reads survive.
    data: String,
}

#[derive(Clone, Serialize)]
struct ExitPayload {
    id: SessionId,
    code: Option<u32>,
}

/// Forwards session output and exit to the webview as events.
pub struct TauriSessionEvents {
    pub app: AppHandle,
}

impl SessionEvents for TauriSessionEvents {
    fn output(&self, id: SessionId, data: &[u8]) {
        let _ = self.app.emit(
            "session-output",
            OutputPayload {
                id,
                data: B64.encode(data),
            },
        );
    }

    fn exit(&self, id: SessionId, code: Option<u32>) {
        let _ = self.app.emit("session-exit", ExitPayload { id, code });
    }
}

#[tauri::command]
pub fn list_encodings() -> &'static [EncodingInfo] {
    ENCODINGS
}

#[tauri::command]
pub async fn list_dir(root: String, dir: String) -> Result<Vec<DirEntryInfo>> {
    blocking(move || ngyfs::list_dir(&PathBuf::from(root), &PathBuf::from(dir))).await
}

#[tauri::command]
pub async fn read_file(
    root: String,
    path: String,
    encoding: Option<String>,
) -> Result<FileContent> {
    blocking(move || {
        ngyfs::read_file(
            &PathBuf::from(root),
            &PathBuf::from(path),
            encoding.as_deref(),
        )
    })
    .await
}

#[tauri::command]
pub async fn write_file(
    root: String,
    path: String,
    text: String,
    encoding: String,
    bom: bool,
) -> Result<()> {
    blocking(move || {
        ngyfs::write_file(
            &PathBuf::from(root),
            &PathBuf::from(path),
            &text,
            &encoding,
            bom,
        )
    })
    .await
}

#[tauri::command]
pub async fn create_entry(
    root: String,
    parent: String,
    name: String,
    kind: EntryKind,
) -> Result<String> {
    blocking(move || ngyfs::create_entry(&PathBuf::from(root), &PathBuf::from(parent), &name, kind))
        .await
}

#[tauri::command]
pub async fn git_status(root: String) -> Result<GitStatus> {
    blocking(move || git::status(&PathBuf::from(root))).await
}

#[tauri::command]
pub async fn git_head_file(
    root: String,
    path: String,
    encoding: Option<String>,
) -> Result<Option<FileContent>> {
    blocking(move || {
        git::head_file(
            &PathBuf::from(root),
            &PathBuf::from(path),
            encoding.as_deref(),
        )
    })
    .await
}

#[tauri::command]
pub async fn session_spawn(
    sessions: State<'_, SessionManager>,
    cwd: String,
    cols: u16,
    rows: u16,
) -> Result<SessionId> {
    sessions.spawn(SpawnOptions {
        cwd: PathBuf::from(cwd),
        cols,
        rows,
        program: None,
        args: None,
    })
}

#[tauri::command]
pub fn session_write(
    sessions: State<'_, SessionManager>,
    id: SessionId,
    data: String,
) -> Result<()> {
    sessions.write(id, data.as_bytes())
}

#[tauri::command]
pub fn session_resize(
    sessions: State<'_, SessionManager>,
    id: SessionId,
    cols: u16,
    rows: u16,
) -> Result<()> {
    sessions.resize(id, cols, rows)
}

#[tauri::command]
pub fn session_kill(sessions: State<'_, SessionManager>, id: SessionId) -> Result<()> {
    sessions.kill(id)
}
