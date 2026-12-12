//! Tauri commands. Thin glue over `ngytree-core`: no logic lives here.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as B64;
use ngytree_core::chat::{
    AgentSummary, ChatLink, ChatRoot, ChatSummary, ChatTranscript, ClaudeStore, missing_paths,
};
use ngytree_core::encoding::{ENCODINGS, EncodingInfo, FileContent};
use ngytree_core::fs::{self as ngyfs, DirEntryInfo, EntryKind, FileStamp};
use ngytree_core::git::{self, Branch, GitStatus};
use ngytree_core::github::{self, Issue, Listing, PullRequest};
use ngytree_core::search::{self, SearchOptions, SearchResult};
use ngytree_core::session::{SessionEvents, SessionId, SessionManager, SpawnOptions};
use ngytree_core::{NgyError, Result};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Arc;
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

/// `expected` is the stamp the file had when it was read; a different stamp
/// on disk fails with a `conflict` error instead of overwriting.
#[tauri::command]
pub async fn write_file(
    root: String,
    path: String,
    text: String,
    encoding: String,
    bom: bool,
    expected: Option<FileStamp>,
) -> Result<FileStamp> {
    blocking(move || {
        ngyfs::write_file(
            &PathBuf::from(root),
            &PathBuf::from(path),
            &text,
            &encoding,
            bom,
            expected,
        )
    })
    .await
}

#[tauri::command]
pub async fn file_stamp(root: String, path: String) -> Result<Option<FileStamp>> {
    blocking(move || ngyfs::stamp(&PathBuf::from(root), &PathBuf::from(path))).await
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

/// Renames a file or folder within its folder; returns the new path.
#[tauri::command]
pub async fn rename_entry(root: String, path: String, new_name: String) -> Result<String> {
    blocking(move || ngyfs::rename_entry(&PathBuf::from(root), &PathBuf::from(path), &new_name))
        .await
}

/// Moves a file or folder into another folder of the repo; returns the new path.
#[tauri::command]
pub async fn move_entry(root: String, path: String, dest_dir: String) -> Result<String> {
    blocking(move || {
        ngyfs::move_entry(
            &PathBuf::from(root),
            &PathBuf::from(path),
            &PathBuf::from(dest_dir),
        )
    })
    .await
}

/// Copies a file or folder into another folder of the repo (or the same one); returns the new path.
#[tauri::command]
pub async fn copy_entry(root: String, path: String, dest_dir: String) -> Result<String> {
    blocking(move || {
        ngyfs::copy_entry(
            &PathBuf::from(root),
            &PathBuf::from(path),
            &PathBuf::from(dest_dir),
        )
    })
    .await
}

/// Finds text in the files of the repo at `root`.
#[tauri::command]
pub async fn search_text(
    root: String,
    query: String,
    options: SearchOptions,
) -> Result<SearchResult> {
    blocking(move || search::search_text(&PathBuf::from(root), &query, options)).await
}

/// Every file of `root` that "Go to file" can offer, relative to it.
#[tauri::command]
pub async fn list_files(root: String) -> Result<Vec<String>> {
    blocking(move || search::list_files(&PathBuf::from(root))).await
}

/// Moves a file or folder to the Trash.
#[tauri::command]
pub async fn delete_entry(root: String, path: String) -> Result<()> {
    blocking(move || ngyfs::delete_entry(&PathBuf::from(root), &PathBuf::from(path))).await
}

/// Stages files, given relative to `root`.
#[tauri::command]
pub async fn git_stage(root: String, paths: Vec<String>) -> Result<()> {
    blocking(move || git::stage(&PathBuf::from(root), &paths)).await
}

/// Takes files, given relative to `root`, out of the index.
#[tauri::command]
pub async fn git_unstage(root: String, paths: Vec<String>) -> Result<()> {
    blocking(move || git::unstage(&PathBuf::from(root), &paths)).await
}

/// Commits what is staged; returns the new commit's short hash.
#[tauri::command]
pub async fn git_commit(root: String, message: String) -> Result<String> {
    blocking(move || git::commit(&PathBuf::from(root), &message)).await
}

/// Local branches of the repo at `root`, newest commit first.
#[tauri::command]
pub async fn git_branches(root: String) -> Result<Vec<Branch>> {
    blocking(move || git::branches(&PathBuf::from(root))).await
}

/// Open pull requests of the repo's GitHub project, through `gh`.
#[tauri::command]
pub async fn github_pulls(root: String) -> Result<Listing<PullRequest>> {
    blocking(move || Ok(github::pull_requests(&PathBuf::from(root)))).await
}

/// Open issues of the repo's GitHub project, through `gh`.
#[tauri::command]
pub async fn github_issues(root: String) -> Result<Listing<Issue>> {
    blocking(move || Ok(github::issues(&PathBuf::from(root)))).await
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

type Sessions<'a> = State<'a, Arc<SessionManager>>;

// Session commands also run off the main thread: a PTY write can block when the
// child is not reading, and must not freeze the window.
/// The command each agent the "+" menu offers is started with. Only these
/// names are accepted, so the webview cannot run an arbitrary command line.
fn agent_command(agent: &str) -> Result<&'static str> {
    match agent {
        "claude" => Ok("claude"),
        "codex" => Ok("codex"),
        "agy" => Ok("agy"),
        other => Err(NgyError::InvalidInput(format!("Unknown agent {other}"))),
    }
}

#[tauri::command]
pub async fn session_spawn(
    sessions: Sessions<'_>,
    cwd: String,
    cols: u16,
    rows: u16,
    agent: Option<String>,
) -> Result<SessionId> {
    let command = agent.as_deref().map(agent_command).transpose()?;
    let sessions = Arc::clone(&sessions);
    blocking(move || {
        sessions.spawn(SpawnOptions {
            cwd: PathBuf::from(cwd),
            cols,
            rows,
            program: None,
            args: None,
            command: command.map(str::to_string),
        })
    })
    .await
}

#[tauri::command]
pub async fn session_write(sessions: Sessions<'_>, id: SessionId, data: String) -> Result<()> {
    let sessions = Arc::clone(&sessions);
    blocking(move || sessions.write(id, data.as_bytes())).await
}

#[tauri::command]
pub async fn session_resize(
    sessions: Sessions<'_>,
    id: SessionId,
    cols: u16,
    rows: u16,
) -> Result<()> {
    let sessions = Arc::clone(&sessions);
    blocking(move || sessions.resize(id, cols, rows)).await
}

#[tauri::command]
pub async fn session_kill(sessions: Sessions<'_>, id: SessionId) -> Result<()> {
    let sessions = Arc::clone(&sessions);
    blocking(move || sessions.kill(id)).await
}

/// How many past conversations the History list shows.
const HISTORY_LIMIT: usize = 50;

fn claude() -> Result<ClaudeStore> {
    ClaudeStore::locate()
        .ok_or_else(|| NgyError::NotFound("No home folder to look for Claude Code in".into()))
}

/// The conversation running in each terminal session, for sessions that run one.
#[tauri::command]
pub async fn chat_links(sessions: Sessions<'_>) -> Result<Vec<ChatLink>> {
    let shells = sessions.pids();
    blocking(move || Ok(claude().map_or_else(|_| Vec::new(), |store| store.links(&shells)))).await
}

/// Which of `paths` no longer exist, for the scripts a session's commands run.
#[tauri::command]
pub async fn paths_missing(paths: Vec<String>) -> Result<Vec<String>> {
    blocking(move || Ok(missing_paths(&paths))).await
}

/// Which of `paths` are files (symlinks to files resolved), for files dropped on the window.
#[tauri::command]
pub async fn files_among(paths: Vec<String>) -> Result<Vec<String>> {
    blocking(move || Ok(ngyfs::files_among(&paths))).await
}

/// Past chats of the repo at `root`: its subfolders and its other worktrees included.
#[tauri::command]
pub async fn chat_list(root: String) -> Result<Vec<ChatSummary>> {
    blocking(move || {
        let mut roots = vec![ChatRoot {
            path: root.clone(),
            worktree: None,
        }];
        match git::worktrees(&PathBuf::from(&root)) {
            Ok(found) => roots.extend(
                found
                    .into_iter()
                    .filter(|p| p.as_path() != std::path::Path::new(&root))
                    .map(|p| ChatRoot {
                        worktree: p.file_name().map(|n| n.to_string_lossy().into_owned()),
                        path: p.to_string_lossy().into_owned(),
                    }),
            ),
            Err(e) => log::warn!(target: "ngytree::chat", "No worktrees for {root}: {e}"),
        }
        claude()?.list(&roots, HISTORY_LIMIT)
    })
    .await
}

/// `None` when the transcript still has `known_size` bytes.
#[tauri::command]
pub async fn chat_read(
    cwd: String,
    id: String,
    known_size: Option<u64>,
) -> Result<Option<ChatTranscript>> {
    blocking(move || claude()?.read(&cwd, &id, known_size)).await
}

/// The subagents chat `id` started, oldest first.
#[tauri::command]
pub async fn chat_agents(cwd: String, id: String) -> Result<Vec<AgentSummary>> {
    blocking(move || claude()?.agents(&cwd, &id)).await
}

/// The transcript of subagent `agent` of chat `id`; `None` when it still has `known_size` bytes.
#[tauri::command]
pub async fn chat_read_agent(
    cwd: String,
    id: String,
    agent: String,
    known_size: Option<u64>,
) -> Result<Option<ChatTranscript>> {
    blocking(move || claude()?.read_agent(&cwd, &id, &agent, known_size)).await
}

/// Writes a line from the webview to the app log.
#[tauri::command]
pub fn log_write(level: String, message: String) {
    let level = match level.as_str() {
        "error" => log::Level::Error,
        "warn" => log::Level::Warn,
        _ => log::Level::Info,
    };
    log::log!(target: "ngytree::web", level, "{message}");
}
