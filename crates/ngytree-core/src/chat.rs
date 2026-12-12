//! Read-only access to AI chat transcripts that coding agents keep on disk.
//!
//! Only Claude Code is supported for now. It writes one JSONL file per
//! conversation under `<config>/projects/<encoded cwd>/<session id>.jsonl`, and
//! one `<config>/sessions/<pid>.json` per running process naming its session.
//!
//! Both formats are internal to Claude Code and change without notice. Records
//! of unknown types are ignored, since new ones appear all the time. A record
//! of a known type that does not have the expected shape rejects the whole
//! transcript: the conversation is hidden and the reason is logged once, so a
//! format change shows up in the log instead of as a wrong or broken timeline.
//! Nothing here may panic: the release build aborts on panic.

use ngytree_shared::{NgyError, Result};
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

/// Which agent wrote a transcript.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Claude,
}

/// Points at one conversation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRef {
    pub provider: Provider,
    pub id: String,
    /// Folder the agent ran in; it decides where the transcript lives.
    pub cwd: String,
}

/// A conversation in a list, without its messages.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSummary {
    #[serde(flatten)]
    pub chat: ChatRef,
    pub title: String,
    /// Last write to the transcript, in milliseconds since the Unix epoch.
    pub updated_at: u64,
    /// Where in the repo the chat ran, when not at its root: a subfolder such
    /// as `apps`, or a worktree's folder name, then any subfolder inside it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub place: Option<String>,
    /// The chat ran in another worktree of the repo.
    pub worktree: bool,
}

/// A folder whose chats belong to a repo: the repo itself or one of its worktrees.
#[derive(Debug, Clone)]
pub struct ChatRoot {
    pub path: String,
    /// Shown for chats under it; `None` for the repo itself.
    pub worktree: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EntryKind {
    /// A prompt the user typed.
    User,
    /// A shell command the user ran from the agent's prompt (`! cmd`).
    Shell,
    /// Text the agent wrote.
    Assistant,
    /// A tool the agent called.
    Tool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatEntry {
    pub id: String,
    pub kind: EntryKind,
    /// Markdown for user and assistant entries; a one-line summary for tools.
    pub text: String,
    /// Tool name, for tool entries.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool: Option<String>,
    /// A shell command the entry ran, when there is one to copy.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    /// The tool's full input as pretty JSON, for tools without a command.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    /// The id of the tool call, for tool entries. A subagent names the call that started it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_use_id: Option<String>,
    /// RFC 3339 time the entry was written.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatTranscript {
    /// Bytes of the file read so far, up to its last whole line. Pass it back:
    /// an unchanged transcript then reads as `None`, a longer one sends only
    /// what was added.
    pub size: u64,
    pub title: String,
    /// How many entries the caller already has: `entries` comes after them.
    /// 0 when `entries` is the whole conversation.
    pub from: usize,
    pub entries: Vec<ChatEntry>,
}

/// Whether a subagent is still at work.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentState {
    Running,
    Done,
}

/// A subagent a conversation started, such as with the `Agent` tool.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSummary {
    pub id: String,
    /// Such as `general-purpose` or `Explore`.
    pub agent_type: String,
    pub description: String,
    /// The tool call in the parent's transcript that started it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_use_id: Option<String>,
    pub state: AgentState,
    /// 1 for an agent the chat started, 2 for one a subagent started, and so on.
    pub depth: u32,
    /// The subagent that started this one, for depth 2 and below.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    /// RFC 3339 time of its first message.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<String>,
    /// Last write to its transcript, in milliseconds since the Unix epoch.
    pub updated_at: u64,
}

/// A terminal session and the conversation running inside it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatLink {
    pub session: u32,
    pub chat: ChatRef,
    /// Commands the agent has running right now. Empty when there are none, or
    /// when they could not be read: this never fails the link.
    pub tasks: Vec<BackgroundTask>,
}

/// A command a Claude Code process is running, such as `python s.py` it started
/// in the background.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundTask {
    pub pid: u32,
    /// The command line as `ps` shows it, cut at `MAX_COMMAND_CHARS`.
    pub command: String,
    /// Seconds since the process started.
    pub elapsed_secs: u64,
}

/// Claude Code's config folder: `$CLAUDE_CONFIG_DIR`, else `~/.claude`.
pub struct ClaudeStore {
    root: PathBuf,
}

/// Longest encoded folder name Claude Code uses before it shortens the name.
const MAX_DIR_NAME: usize = 200;
const TITLE_CHARS: usize = 80;

impl ClaudeStore {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    pub fn locate() -> Option<Self> {
        if let Some(dir) = std::env::var_os("CLAUDE_CONFIG_DIR").filter(|d| !d.is_empty()) {
            return Some(Self::new(PathBuf::from(dir)));
        }
        let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"))?;
        Some(Self::new(PathBuf::from(home).join(".claude")))
    }

    /// The folder holding transcripts started in `cwd`, if there is one.
    fn project_dir(&self, cwd: &str) -> Option<PathBuf> {
        let projects = self.root.join("projects");
        let name = encode_cwd(cwd);
        let exact = projects.join(&name);
        if exact.is_dir() {
            return Some(exact);
        }
        // Long paths are cut and given a hash suffix we cannot recompute.
        // `name` is ASCII, so any byte offset is a char boundary.
        let prefix = name.get(..MAX_DIR_NAME)?;
        fs::read_dir(&projects)
            .ok()?
            .flatten()
            .map(|e| e.path())
            .find(|p| {
                p.is_dir()
                    && p.file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| n.starts_with(prefix))
            })
    }

    /// Conversations started in any of `roots` or a folder below one, most
    /// recently written first. Transcripts that cannot be read, or hold no
    /// conversation, are left out.
    pub fn list(&self, roots: &[ChatRoot], limit: usize) -> Result<Vec<ChatSummary>> {
        let projects = self.root.join("projects");
        let Ok(dirs) = fs::read_dir(&projects) else {
            return Ok(Vec::new());
        };
        // Folder names are lossy (`/a/b-c` and `/a/b/c` look alike), so a name
        // only picks candidates; the cwd inside each transcript decides.
        let prefixes: Vec<String> = roots.iter().map(|r| encode_cwd(&r.path)).collect();
        let mut candidates: Vec<PathBuf> = dirs
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.file_name().and_then(|n| n.to_str()).is_some_and(|name| {
                    prefixes.iter().any(|pre| {
                        name == pre
                            || name
                                .strip_prefix(pre.as_str())
                                .is_some_and(|r| r.starts_with('-'))
                    })
                })
            })
            .collect();
        for root in roots {
            if let Some(dir) = self.project_dir(&root.path)
                && !candidates.contains(&dir)
            {
                candidates.push(dir);
            }
        }

        let mut files: Vec<(PathBuf, String, u64, u64)> = candidates
            .iter()
            .filter_map(|dir| fs::read_dir(dir).ok())
            .flat_map(|entries| entries.flatten())
            .filter_map(|e| {
                let path = e.path();
                let id = path
                    .file_name()?
                    .to_str()?
                    .strip_suffix(".jsonl")?
                    .to_string();
                if !valid_id(&id) {
                    return None;
                }
                let meta = e.metadata().ok()?;
                if !meta.is_file() {
                    return None;
                }
                let modified = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX));
                Some((path, id, modified, meta.len()))
            })
            .collect();
        files.sort_by_key(|f| std::cmp::Reverse(f.2));
        let mut seen = HashSet::new();
        Ok(files
            .into_iter()
            .filter(|f| seen.insert(f.1.clone()))
            .filter_map(|(path, id, updated_at, size)| {
                let meta = cached_meta(&path, size)?;
                let cwd = meta.cwd?;
                let (root, rest) = locate(roots, &cwd)?;
                let place = match (&root.worktree, rest) {
                    (None, "") => None,
                    (None, sub) => Some(sub.to_string()),
                    (Some(name), "") => Some(name.clone()),
                    (Some(name), sub) => Some(format!("{name}/{sub}")),
                };
                Some(ChatSummary {
                    chat: ChatRef {
                        provider: Provider::Claude,
                        id,
                        cwd,
                    },
                    title: meta.title,
                    updated_at,
                    place,
                    worktree: root.worktree.is_some(),
                })
            })
            .take(limit)
            .collect())
    }

    /// The transcript file of chat `id`, looked up first where `cwd` puts it.
    fn find_transcript(&self, cwd: &str, id: &str) -> Option<PathBuf> {
        let name = format!("{id}.jsonl");
        if let Some(path) = self
            .project_dir(cwd)
            .map(|d| d.join(&name))
            .filter(|p| p.is_file())
        {
            return Some(path);
        }
        // Chats are polled: remember where a scan of every project folder found one.
        static FOUND: Mutex<Option<HashMap<PathBuf, PathBuf>>> = Mutex::new(None);
        let key = self.root.join(&name);
        let mut found = FOUND.lock().ok();
        if let Some(path) = found
            .as_mut()
            .and_then(|f| f.get_or_insert_with(HashMap::new).get(&key))
            .filter(|p| p.is_file())
        {
            return Some(path.clone());
        }
        let path = fs::read_dir(self.root.join("projects"))
            .ok()?
            .flatten()
            .map(|e| e.path().join(&name))
            .find(|p| p.is_file())?;
        if let Some(map) = found.as_mut().and_then(|f| f.as_mut()) {
            if map.len() >= CACHE_LIMIT {
                map.clear();
            }
            map.insert(key, path.clone());
        }
        Some(path)
    }

    /// Reads a conversation. Returns `None` when its size still equals `known_size`.
    pub fn read(
        &self,
        cwd: &str,
        id: &str,
        known_size: Option<u64>,
    ) -> Result<Option<ChatTranscript>> {
        if !valid_id(id) {
            return Err(NgyError::InvalidInput(format!("Bad chat id {id}")));
        }
        let path = self
            .find_transcript(cwd, id)
            .ok_or_else(|| NgyError::NotFound(format!("No transcript for chat {id}")))?;
        read_since(&path, false, known_size, cwd)
            .map_err(|e| e.unless_unreadable(format!("Chat {id} could not be read; see the log")))
    }

    /// The folder holding the subagents of chat `id`, next to its transcript.
    fn agents_dir(&self, cwd: &str, id: &str) -> Result<Option<PathBuf>> {
        if !valid_id(id) {
            return Err(NgyError::InvalidInput(format!("Bad chat id {id}")));
        }
        Ok(self
            .find_transcript(cwd, id)
            .map(|path| path.with_extension("").join("subagents")))
    }

    /// The subagents chat `id` started, as a tree in start order: each agent is
    /// followed by the agents it started. Empty when it started none.
    pub fn agents(&self, cwd: &str, id: &str) -> Result<Vec<AgentSummary>> {
        let Some(dir) = self.agents_dir(cwd, id)? else {
            return Ok(Vec::new());
        };
        let Ok(items) = fs::read_dir(&dir) else {
            return Ok(Vec::new());
        };
        let mut agents: Vec<AgentSummary> = items
            .flatten()
            .filter_map(|item| {
                let name = item.file_name();
                let agent = name
                    .to_str()?
                    .strip_prefix("agent-")?
                    .strip_suffix(".meta.json")?;
                valid_id(agent).then(|| read_agent_meta(&dir, agent))?
            })
            .collect();
        // One with no transcript yet was just started, so it is the newest: last, not first.
        agents.sort_by(|a, b| {
            (a.started_at.is_none(), &a.started_at, &a.id).cmp(&(
                b.started_at.is_none(),
                &b.started_at,
                &b.id,
            ))
        });
        Ok(tree_order(agents))
    }

    /// Reads the transcript of subagent `agent` of chat `id`. Returns `None`
    /// when its size still equals `known_size`.
    pub fn read_agent(
        &self,
        cwd: &str,
        id: &str,
        agent: &str,
        known_size: Option<u64>,
    ) -> Result<Option<ChatTranscript>> {
        if !valid_id(agent) {
            return Err(NgyError::InvalidInput(format!("Bad agent id {agent}")));
        }
        let path = self
            .agents_dir(cwd, id)?
            .map(|dir| dir.join(format!("agent-{agent}.jsonl")))
            .filter(|p| p.is_file())
            .ok_or_else(|| NgyError::NotFound(format!("No transcript for agent {agent}")))?;
        read_since(&path, true, known_size, cwd).map_err(|e| {
            e.unless_unreadable(format!("Agent {agent} could not be read; see the log"))
        })
    }

    /// Finds Claude Code running under each `(session, shell pid)` pair.
    pub fn links(&self, shells: &[(u32, u32)]) -> Vec<ChatLink> {
        if shells.is_empty() {
            return Vec::new();
        }
        let table = process_table();
        shells
            .iter()
            .filter_map(|&(session, pid)| {
                descendants(&table, pid)
                    .into_iter()
                    .find_map(|child| self.running_chat(child).map(|chat| (child, chat)))
                    .map(|(claude, chat)| ChatLink {
                        session,
                        chat,
                        tasks: background_tasks(&table, claude),
                    })
            })
            .collect()
    }

    fn running_chat(&self, pid: u32) -> Option<ChatRef> {
        let path = self.root.join("sessions").join(format!("{pid}.json"));
        // Most processes are not Claude Code: a missing file is the normal case.
        let raw = fs::read_to_string(&path).ok()?;
        let found = serde_json::from_str::<Value>(&raw)
            .map_err(|e| e.to_string())
            .and_then(|v| {
                let field = |key: &str| {
                    v.get(key)
                        .and_then(Value::as_str)
                        .map(str::to_string)
                        .ok_or_else(|| format!("no string field `{key}`"))
                };
                let id = field("sessionId")?;
                if !valid_id(&id) {
                    return Err(format!("unexpected session id {id:?}"));
                }
                Ok(ChatRef {
                    provider: Provider::Claude,
                    id,
                    cwd: field("cwd")?,
                })
            });
        found
            .map_err(|e| warn_once(format!("{}: {e}", path.display())))
            .ok()
    }
}

/// Why a transcript read failed: the file could not be opened (an I/O error
/// the UI can show), or its content is not understood (logged; the UI hides
/// the conversation).
enum ReadError {
    Io(NgyError),
    Unreadable,
}

impl ReadError {
    fn unless_unreadable(self, message: String) -> NgyError {
        match self {
            Self::Io(e) => e,
            Self::Unreadable => NgyError::Unsupported(message),
        }
    }
}

/// What has been parsed of one transcript file. Claude Code only appends to
/// a transcript, so a poll parses just the lines added since.
struct Progress {
    /// Bytes of whole lines parsed so far.
    offset: u64,
    /// The bytes right before `offset`, to notice a file that was rewritten
    /// rather than appended to.
    tail: Vec<u8>,
    state: ParseState,
    /// Entry counts at recent `offset`s a caller was sent, oldest first.
    marks: VecDeque<(u64, usize)>,
    /// Polls since this file was last read, to drop the least used first.
    last_used: u64,
}

const TAIL_BYTES: usize = 64;
const MARKS: usize = 16;
/// Transcripts kept parsed at once; each holds its whole conversation.
const PROGRESS_LIMIT: usize = 24;

type ProgressCache = HashMap<(PathBuf, bool), Progress>;
static PROGRESS: Mutex<Option<ProgressCache>> = Mutex::new(None);
static READS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Reads a transcript, parsing only what was appended since the last read.
/// `None` when the caller, at `known_size`, is already up to date.
///
/// Relies on transcripts only growing at the end, as Claude Code writes them.
/// A file that was rewritten is noticed only when the bytes just before the
/// last parsed offset changed, or it got shorter; an edit further up in a file
/// that also grew is not seen until the transcript is read from the start again.
fn read_since(
    path: &Path,
    sidechains: bool,
    known_size: Option<u64>,
    cwd: &str,
) -> std::result::Result<Option<ChatTranscript>, ReadError> {
    use std::io::{Read, Seek, SeekFrom};
    let key = (path.to_path_buf(), sidechains);
    let taken = PROGRESS
        .lock()
        .ok()
        .and_then(|mut c| c.as_mut().and_then(|c| c.remove(&key)));
    let mut file = fs::File::open(path).map_err(|e| ReadError::Io(NgyError::from_io(path, &e)))?;
    let io = |e: std::io::Error| ReadError::Io(NgyError::from_io(path, &e));
    let len = file.metadata().map_err(io)?.len();

    // Keep what was parsed only if the file still starts with it.
    let mut progress = taken
        .filter(|p| p.offset <= len && still_ends_with(&mut file, p.offset, &p.tail))
        .unwrap_or_else(|| Progress {
            offset: 0,
            tail: Vec::new(),
            state: ParseState::default(),
            marks: VecDeque::new(),
            last_used: 0,
        });
    file.seek(SeekFrom::Start(progress.offset)).map_err(io)?;
    let mut added = Vec::new();
    file.read_to_end(&mut added).map_err(io)?;
    // The agent may be writing the last line right now: only take whole lines.
    let whole = added.iter().rposition(|&b| b == b'\n').map_or(0, |i| i + 1);
    if whole > 0 {
        let text = std::str::from_utf8(&added[..whole]).map_err(|e| {
            warn_once(format!("{}: not UTF-8 ({e})", path.display()));
            ReadError::Unreadable
        })?;
        if let Err(e) = progress.state.feed(text, sidechains) {
            warn_once(format!("{}: {e}", path.display()));
            return Err(ReadError::Unreadable);
        }
        progress.offset += whole as u64;
        progress.tail = [progress.tail.as_slice(), &added[..whole]].concat();
        let cut = progress.tail.len().saturating_sub(TAIL_BYTES);
        progress.tail.drain(..cut);
    }

    let offset = progress.offset;
    let count = progress.state.entries.len();
    let result = if known_size == Some(offset) {
        None
    } else {
        // A caller at a size it was sent before gets only the entries added since.
        let from = known_size
            .and_then(|k| progress.marks.iter().find(|(o, _)| *o == k))
            .map_or(0, |&(_, n)| n);
        if progress.marks.back().map(|m| m.0) != Some(offset) {
            progress.marks.push_back((offset, count));
            if progress.marks.len() > MARKS {
                progress.marks.pop_front();
            }
        }
        Some(progress.state.transcript(offset, from, cwd))
    };

    progress.last_used = READS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    if let Ok(mut cache) = PROGRESS.lock() {
        let cache = cache.get_or_insert_with(HashMap::new);
        if cache.len() >= PROGRESS_LIMIT
            && let Some(oldest) = cache
                .iter()
                .min_by_key(|(_, p)| p.last_used)
                .map(|(k, _)| k.clone())
        {
            cache.remove(&oldest);
        }
        cache.insert(key, progress);
    }
    Ok(result)
}

/// Whether the `tail.len()` bytes before `offset` in `file` are `tail`.
fn still_ends_with(file: &mut fs::File, offset: u64, tail: &[u8]) -> bool {
    use std::io::{Read, Seek, SeekFrom};
    let mut found = vec![0; tail.len()];
    file.seek(SeekFrom::Start(offset - tail.len() as u64))
        .is_ok()
        && file.read_exact(&mut found).is_ok()
        && found == tail
}

/// One subagent from its `agent-<id>.meta.json`, or `None` (logged) when the
/// file cannot be understood.
fn read_agent_meta(dir: &Path, agent: &str) -> Option<AgentSummary> {
    let meta_path = dir.join(format!("agent-{agent}.meta.json"));
    let parsed = fs::read_to_string(&meta_path)
        .map_err(|e| e.to_string())
        .and_then(|raw| serde_json::from_str::<Value>(&raw).map_err(|e| e.to_string()))
        .and_then(|v| {
            let text = |key: &str| {
                v.get(key)
                    .and_then(Value::as_str)
                    .map(str::to_string)
                    .ok_or_else(|| format!("no string field `{key}`"))
            };
            Ok((
                text("agentType")?,
                text("description")?,
                v.get("toolUseId")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                v.get("finished").and_then(Value::as_bool) == Some(true),
                v.get("spawnDepth").and_then(Value::as_u64).unwrap_or(1),
                v.get("parentAgentId")
                    .and_then(Value::as_str)
                    .map(str::to_string),
            ))
        });
    let (agent_type, description, tool_use_id, finished, depth, parent_id) = parsed
        .map_err(|e| warn_once(format!("{}: {e}", meta_path.display())))
        .ok()?;
    // The transcript appears with the agent's first message; until then the meta file stands in.
    let log = dir.join(format!("agent-{agent}.jsonl"));
    let file_meta = fs::metadata(&log)
        .or_else(|_| fs::metadata(&meta_path))
        .ok()?;
    let updated_at = file_meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX));
    Some(AgentSummary {
        id: agent.to_string(),
        agent_type,
        description,
        tool_use_id,
        state: if finished {
            AgentState::Done
        } else {
            AgentState::Running
        },
        depth: u32::try_from(depth).unwrap_or(u32::MAX),
        parent_id,
        started_at: first_timestamp(&log),
        updated_at,
    })
}

/// Most entries a polled-path cache keeps before it starts over.
const CACHE_LIMIT: usize = 4096;

/// `agents` (in start order) reordered so each agent comes right after the
/// one that started it, with its own children after it. An agent whose parent
/// is not in the list stays where it was.
fn tree_order(agents: Vec<AgentSummary>) -> Vec<AgentSummary> {
    let ids: HashSet<&str> = agents.iter().map(|a| a.id.as_str()).collect();
    let mut children: HashMap<&str, Vec<usize>> = HashMap::new();
    let mut roots = Vec::new();
    for (i, a) in agents.iter().enumerate() {
        match a
            .parent_id
            .as_deref()
            .filter(|p| ids.contains(p) && *p != a.id)
        {
            Some(parent) => children.entry(parent).or_default().push(i),
            None => roots.push(i),
        }
    }
    let mut order = Vec::with_capacity(agents.len());
    let mut seen = vec![false; agents.len()];
    let mut stack: Vec<usize> = roots.into_iter().rev().collect();
    while let Some(i) = stack.pop() {
        if std::mem::replace(&mut seen[i], true) {
            continue;
        }
        order.push(i);
        if let Some(kids) = children.get(agents[i].id.as_str()) {
            stack.extend(kids.iter().rev());
        }
    }
    // A parent cycle has no root to reach it from: keep those agents, at the end.
    order.extend((0..agents.len()).filter(|&i| !seen[i]));
    let mut slots: Vec<Option<AgentSummary>> = agents.into_iter().map(Some).collect();
    order.into_iter().filter_map(|i| slots[i].take()).collect()
}

/// The `timestamp` of a transcript's first record. That record never changes
/// and can be a long prompt, so a found one is remembered.
fn first_timestamp(path: &Path) -> Option<String> {
    use std::io::BufRead;
    static KNOWN: Mutex<Option<HashMap<PathBuf, String>>> = Mutex::new(None);
    if let Some(found) = KNOWN
        .lock()
        .ok()
        .and_then(|k| k.as_ref().and_then(|k| k.get(path).cloned()))
    {
        return Some(found);
    }
    let mut line = String::new();
    std::io::BufReader::new(fs::File::open(path).ok()?)
        .read_line(&mut line)
        .ok()?;
    let found = timestamp(&serde_json::from_str(&line).ok()?)?;
    if let Ok(mut known) = KNOWN.lock() {
        let known = known.get_or_insert_with(HashMap::new);
        if known.len() >= CACHE_LIMIT {
            known.clear();
        }
        known.insert(path.to_path_buf(), found.clone());
    }
    Some(found)
}

/// Logs a warning the first time it is seen. Chats are polled, so the same
/// problem would otherwise fill the log every few seconds.
fn warn_once(message: String) {
    static SEEN: Mutex<Option<HashSet<String>>> = Mutex::new(None);
    if let Ok(mut seen) = SEEN.lock() {
        let seen = seen.get_or_insert_with(HashSet::new);
        if seen.len() >= 1000 {
            seen.clear();
        }
        if !seen.insert(message.clone()) {
            return;
        }
    }
    log::warn!(target: "ngytree::chat", "{message}");
}

/// Claude Code names a project folder after its path with every other character turned into `-`.
fn encode_cwd(cwd: &str) -> String {
    cwd.chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect()
}

/// Session ids are UUIDs. Anything else could escape the projects folder.
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// One row of `ps`.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Proc {
    pid: u32,
    ppid: u32,
    /// Seconds since it started.
    elapsed: u64,
    command: String,
}

/// `ps` output as one `Proc` per process. Empty where `ps` is unavailable.
fn process_table() -> Vec<Proc> {
    if cfg!(windows) {
        return Vec::new();
    }
    // `-ww`: without it `ps` cuts the command line at the terminal's width.
    let out = match std::process::Command::new("ps")
        .args([
            "-A", "-ww", "-o", "pid=", "-o", "ppid=", "-o", "etime=", "-o", "command=",
        ])
        .output()
    {
        Ok(out) => out,
        Err(e) => {
            warn_once(format!("Could not list processes with ps: {e}"));
            return Vec::new();
        }
    };
    parse_ps(&String::from_utf8_lossy(&out.stdout))
}

/// Reads `pid ppid etime command` lines. A line that does not fit is skipped:
/// a process can exit between `ps` listing it and printing it.
fn parse_ps(text: &str) -> Vec<Proc> {
    text.lines()
        .filter_map(|line| {
            let mut rest = line.trim_start();
            let mut field = || {
                let end = rest.find(char::is_whitespace)?;
                let (head, tail) = rest.split_at(end);
                rest = tail.trim_start();
                Some(head)
            };
            let pid = field()?.parse().ok()?;
            let ppid = field()?.parse().ok()?;
            let elapsed = parse_etime(field()?)?;
            let command = rest.trim_end();
            // A process that is exiting can print no command.
            if command.is_empty() {
                return None;
            }
            Some(Proc {
                pid,
                ppid,
                elapsed,
                command: command.to_string(),
            })
        })
        .collect()
}

/// `ps` elapsed time, `[[dd-]hh:]mm:ss`, in seconds.
fn parse_etime(text: &str) -> Option<u64> {
    let (days, clock) = match text.split_once('-') {
        Some((d, c)) => (d.parse::<u64>().ok()?, c),
        None => (0, text),
    };
    let mut secs = 0u64;
    let mut parts = 0;
    for part in clock.split(':') {
        secs = secs
            .checked_mul(60)?
            .checked_add(part.parse::<u64>().ok()?)?;
        parts += 1;
    }
    if !(2..=3).contains(&parts) {
        return None;
    }
    days.checked_mul(86_400)?.checked_add(secs)
}

fn children_of(table: &[Proc]) -> HashMap<u32, Vec<&Proc>> {
    let mut children: HashMap<u32, Vec<&Proc>> = HashMap::new();
    for p in table {
        children.entry(p.ppid).or_default().push(p);
    }
    children
}

/// Longest command line kept, in characters.
const MAX_COMMAND_CHARS: usize = 300;
/// Most commands reported per session.
const MAX_TASKS: usize = 20;

fn program_name(command: &str) -> &str {
    let program = command.split_whitespace().next().unwrap_or("");
    program
        .rsplit('/')
        .next()
        .unwrap_or("")
        .trim_start_matches('-')
}

/// Whether `command` runs a shell, such as the `zsh -c ...` Claude Code wraps
/// each command in. Its command line says nothing about what it runs.
fn is_shell(command: &str) -> bool {
    matches!(
        program_name(command),
        "sh" | "bash" | "zsh" | "dash" | "fish" | "ksh"
    )
}

/// The commands the Claude Code process `claude` is running: below each
/// shell it started, the first process that is not a shell. Oldest first.
/// A process `claude` starts directly, not through a shell, is one of its own
/// helpers and is not listed.
///
/// Reading `ps` is the only thing this relies on, so it does not break when
/// Claude Code changes its files. When a shell has nothing below it, what it runs
/// cannot be read: that is logged and nothing is listed for it.
fn background_tasks(table: &[Proc], claude: u32) -> Vec<BackgroundTask> {
    if !table.iter().any(|p| p.pid == claude) {
        return Vec::new();
    }
    let children = children_of(table);
    let mut tasks = Vec::new();
    let mut unreadable = false;
    let mut seen = HashSet::from([claude]);
    let mut stack: Vec<&Proc> = children
        .get(&claude)
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .copied()
        // Claude Code runs every command in a shell of its own, even a lone one. What it
        // starts directly (MCP servers, plugins, `caffeinate`) is not a command it ran.
        .filter(|p| is_shell(&p.command))
        .collect();
    while let Some(p) = stack.pop() {
        if !seen.insert(p.pid) || p.command.ends_with("<defunct>") {
            continue;
        }
        if !is_shell(&p.command) {
            tasks.push(BackgroundTask {
                pid: p.pid,
                command: p.command.chars().take(MAX_COMMAND_CHARS).collect(),
                elapsed_secs: p.elapsed,
            });
            continue;
        }
        let below = children.get(&p.pid).map(Vec::as_slice).unwrap_or_default();
        if below.is_empty() {
            unreadable = true;
        }
        stack.extend(below.iter().copied());
    }
    if unreadable {
        warn_once(
            "A background process is running under Claude Code, but what it runs could not be read."
                .into(),
        );
    }
    tasks.sort_by(|a, b| b.elapsed_secs.cmp(&a.elapsed_secs).then(a.pid.cmp(&b.pid)));
    tasks.truncate(MAX_TASKS);
    tasks
}

/// Most paths `missing_paths` looks at in one call.
const MAX_PATHS: usize = 64;

/// Which of `paths` no longer exist: the scripts a session's commands were started
/// from, for the list to say one was deleted. It looks only at absolute paths and
/// tells nothing about a file but whether it is there; one it cannot tell about
/// (no permission to look) counts as present.
pub fn missing_paths(paths: &[String]) -> Vec<String> {
    paths
        .iter()
        .take(MAX_PATHS)
        .filter(|p| {
            let path = Path::new(p.as_str());
            path.is_absolute()
                && matches!(fs::metadata(path), Err(e) if e.kind() == std::io::ErrorKind::NotFound)
        })
        .cloned()
        .collect()
}

/// Every process below `root`, nearest first.
fn descendants(table: &[Proc], root: u32) -> Vec<u32> {
    let children = children_of(table);
    let mut seen = HashSet::from([root]);
    let mut found = Vec::new();
    let mut queue = VecDeque::from([root]);
    while let Some(pid) = queue.pop_front() {
        for child in children.get(&pid).map(Vec::as_slice).unwrap_or_default() {
            if seen.insert(child.pid) {
                found.push(child.pid);
                queue.push_back(child.pid);
            }
        }
    }
    found
}

/// Reads and parses a transcript, logging why when it cannot.
fn read_transcript(path: &Path, sidechains: bool) -> Option<Parsed> {
    let parsed = fs::read_to_string(path)
        .map_err(|e| e.to_string())
        .and_then(|text| parse_transcript(&text, sidechains));
    parsed
        .map_err(|e| warn_once(format!("{}: {e}", path.display())))
        .ok()
}

/// The root a folder belongs to, most specific first, and the folder's path below it.
fn locate<'a, 'b>(roots: &'a [ChatRoot], cwd: &'b str) -> Option<(&'a ChatRoot, &'b str)> {
    roots
        .iter()
        .filter_map(|r| {
            let root = r.path.trim_end_matches('/');
            let rest = cwd.strip_prefix(root)?;
            if rest.is_empty() {
                Some((r, ""))
            } else {
                rest.strip_prefix('/').map(|sub| (r, sub))
            }
        })
        .min_by_key(|(_, rest)| rest.len())
}

/// Shows an absolute path relative to `base`, or under `~`, when it is inside one.
fn relative_path(text: &str, base: &str, home: Option<&str>) -> String {
    let inside = |root: &str| {
        let root = root.trim_end_matches('/');
        if root.is_empty() {
            return None;
        }
        let rest = text.strip_prefix(root)?;
        if rest.is_empty() {
            Some("")
        } else {
            rest.strip_prefix('/')
        }
    };
    if let Some(rest) = inside(base) {
        return if rest.is_empty() {
            ".".into()
        } else {
            rest.into()
        };
    }
    if let Some(rest) = home.and_then(inside) {
        return if rest.is_empty() {
            "~".into()
        } else {
            format!("~/{rest}")
        };
    }
    text.to_string()
}

#[derive(Clone)]
struct Meta {
    title: String,
    cwd: Option<String>,
}

/// Title and folder keyed by transcript path and size, so a list does not
/// re-read unchanged files. `None` marks a transcript that is hidden.
type MetaCache = HashMap<PathBuf, (u64, Option<Meta>)>;
static METAS: Mutex<Option<MetaCache>> = Mutex::new(None);

fn cached_meta(path: &Path, size: u64) -> Option<Meta> {
    if let Ok(cache) = METAS.lock()
        && let Some((cached_size, meta)) = cache.as_ref().and_then(|c| c.get(path))
        && *cached_size == size
    {
        return meta.clone();
    }
    let meta = read_transcript(path, false)
        .filter(|p| !p.entries.is_empty())
        .map(|p| Meta {
            title: p.title,
            cwd: p.cwd,
        });
    if let Ok(mut cache) = METAS.lock() {
        cache
            .get_or_insert_with(HashMap::new)
            .insert(path.to_path_buf(), (size, meta.clone()));
    }
    meta
}

fn shorten(text: &str, max: usize) -> String {
    let text = text.trim();
    match text.char_indices().nth(max) {
        Some((i, _)) => format!("{}…", text.get(..i).unwrap_or(text).trim_end()),
        None => text.to_string(),
    }
}

fn first_line(text: &str) -> &str {
    text.lines().next().unwrap_or_default()
}

struct Parsed {
    title: String,
    entries: Vec<ChatEntry>,
    /// The folder the agent started in: the first `cwd` a record names.
    cwd: Option<String>,
}

type Shape<T> = std::result::Result<T, String>;

/// A transcript parsed line by line, so lines appended later can be added.
#[derive(Default)]
struct ParseState {
    entries: Vec<ChatEntry>,
    ai_title: Option<String>,
    /// The folder the agent started in: the first `cwd` a record names.
    cwd: Option<String>,
    /// Lines parsed so far, for error messages.
    lines: usize,
}

impl ParseState {
    /// Parses whole lines. Records of subagents (`isSidechain`) are skipped
    /// unless `sidechains`: a subagent's own transcript holds nothing else.
    fn feed(&mut self, complete: &str, sidechains: bool) -> Shape<()> {
        for line in complete.lines() {
            self.lines += 1;
            if line.trim().is_empty() {
                continue;
            }
            let number = self.lines;
            let at_line = |e: String| format!("line {number}: {e}");
            let v: Value =
                serde_json::from_str(line).map_err(|e| at_line(format!("not JSON ({e})")))?;
            if !v.is_object() {
                return Err(at_line("not a JSON object".into()));
            }
            if !sidechains && v.get("isSidechain").and_then(Value::as_bool) == Some(true) {
                continue;
            }
            if self.cwd.is_none() {
                self.cwd = v.get("cwd").and_then(Value::as_str).map(str::to_string);
            }
            let id = v.get("uuid").and_then(Value::as_str).unwrap_or_default();
            match v.get("type").and_then(Value::as_str) {
                Some("ai-title") => {
                    let title = v
                        .get("aiTitle")
                        .and_then(Value::as_str)
                        .ok_or_else(|| at_line("ai-title without a string `aiTitle`".into()))?;
                    self.ai_title = Some(title.to_string());
                }
                Some("user") => self.entries.extend(user_entries(&v, id).map_err(at_line)?),
                Some("assistant") => self
                    .entries
                    .extend(assistant_entries(&v, id).map_err(at_line)?),
                _ => {}
            }
        }
        Ok(())
    }

    fn title(&self) -> String {
        self.ai_title
            .clone()
            .or_else(|| {
                self.entries
                    .iter()
                    .find(|e| e.kind == EntryKind::User)
                    .map(|e| first_line(&e.text).to_string())
            })
            .map_or_else(|| "Untitled".to_string(), |t| shorten(&t, TITLE_CHARS))
    }

    /// The entries from index `from` on as the UI gets them: tool paths
    /// shortened against the folder the agent ran in, or `~`.
    fn transcript(&self, size: u64, from: usize, cwd: &str) -> ChatTranscript {
        let base = self.cwd.as_deref().unwrap_or(cwd);
        let home = std::env::var("HOME").ok().filter(|h| !h.is_empty());
        let entries = self
            .entries
            .get(from..)
            .unwrap_or_default()
            .iter()
            .map(|e| {
                let mut e = e.clone();
                if e.kind == EntryKind::Tool {
                    e.text = relative_path(&e.text, base, home.as_deref());
                }
                e
            })
            .collect();
        ChatTranscript {
            size,
            title: self.title(),
            from,
            entries,
        }
    }
}

/// Parses a whole transcript.
fn parse_transcript(text: &str, sidechains: bool) -> Shape<Parsed> {
    // The agent may be writing the last line right now: only read whole lines.
    let complete = if text.ends_with('\n') {
        text
    } else {
        text.rsplit_once('\n').map_or("", |(done, _)| done)
    };
    let mut state = ParseState::default();
    state.feed(complete, sidechains)?;
    Ok(Parsed {
        title: state.title(),
        cwd: state.cwd,
        entries: state.entries,
    })
}

fn timestamp(v: &Value) -> Option<String> {
    v.get("timestamp")
        .and_then(Value::as_str)
        .map(str::to_string)
}

/// The text between `<tag>` and `</tag>`, if `text` starts with that tag.
fn tagged<'a>(text: &'a str, tag: &str) -> Option<&'a str> {
    let rest = text.trim_start().strip_prefix(&format!("<{tag}>"))?;
    Some(rest.split(&format!("</{tag}>")).next().unwrap_or(rest))
}

/// The tag when `text` is a notice the agent wrapped in one, such as `<local-command-stdout>`.
/// The agent's wrappers have a lowercase name with a hyphen or underscore, a closing tag, and end with a tag, which keeps a prompt
/// that merely starts with `<` (`<Button /> is misaligned`, `<div> overflows`) from being taken for one.
fn wrapper_tag(text: &str) -> Option<&str> {
    let rest = text.trim_start().strip_prefix('<')?;
    let end = rest
        .find(|c: char| !(c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_'))?;
    let tag = &rest[..end];
    let named = tag.contains(['-', '_']) && tag.starts_with(|c: char| c.is_ascii_lowercase());
    let opened = rest[end..].starts_with(['>', ' ', '\n', '\t']);
    let closed = text.trim_end().ends_with('>') && text.contains(&format!("</{tag}>"));
    (named && opened && closed).then_some(tag)
}

/// Removes `<system-reminder>` blocks the agent adds to prompts.
fn strip_reminders(text: &str) -> String {
    const OPEN: &str = "<system-reminder>";
    const CLOSE: &str = "</system-reminder>";
    let mut out = String::new();
    let mut rest = text;
    while let Some((before, after)) = rest.split_once(OPEN) {
        out.push_str(before);
        rest = after.split_once(CLOSE).map_or("", |(_, tail)| tail);
    }
    out.push_str(rest);
    out.trim().to_string()
}

/// The `message.content` of a user or assistant record.
fn content(v: &Value) -> Shape<&Value> {
    v.get("message")
        .and_then(|m| m.get("content"))
        .ok_or_else(|| "no `message.content`".to_string())
}

/// The blocks of a content array, each checked to be an object with a `type`.
fn blocks(content: &Value) -> Shape<Vec<(&str, &Value)>> {
    let Some(items) = content.as_array() else {
        return Err("`message.content` is neither a string nor an array".into());
    };
    items
        .iter()
        .map(|b| {
            b.get("type")
                .and_then(Value::as_str)
                .map(|t| (t, b))
                .ok_or_else(|| "content block without a string `type`".to_string())
        })
        .collect()
}

fn block_text<'a>(block: &'a Value, kind: &str) -> Shape<&'a str> {
    block
        .get("text")
        .and_then(Value::as_str)
        .ok_or_else(|| format!("{kind} block without a string `text`"))
}

fn user_entries(v: &Value, id: &str) -> Shape<Vec<ChatEntry>> {
    if v.get("isMeta").and_then(Value::as_bool) == Some(true)
        || v.get("promptSource").and_then(Value::as_str) == Some("system")
    {
        return Ok(Vec::new());
    }
    let at = timestamp(v);
    let entry = |kind, text: String, command| ChatEntry {
        id: id.to_string(),
        kind,
        text,
        tool: None,
        command,
        detail: None,
        tool_use_id: None,
        at: at.clone(),
    };
    let content = content(v)?;
    if let Some(text) = content.as_str() {
        if let Some(cmd) = tagged(text, "bash-input") {
            let cmd = cmd.trim().to_string();
            return Ok(vec![entry(EntryKind::Shell, cmd.clone(), Some(cmd))]);
        }
        if let Some(name) = tagged(text, "command-name") {
            let args = text
                .split_once("<command-args>")
                .and_then(|(_, rest)| rest.split_once("</command-args>"))
                .map_or("", |(args, _)| args.trim());
            let line = format!("{} {args}", name.trim()).trim().to_string();
            return Ok(vec![entry(EntryKind::User, line, None)]);
        }
        // Output of local commands and other wrapped notices are not the user's words.
        if wrapper_tag(text).is_some_and(|tag| tag != "system-reminder") {
            return Ok(Vec::new());
        }
        let text = strip_reminders(text);
        return Ok(if text.is_empty() {
            Vec::new()
        } else {
            vec![entry(EntryKind::User, text, None)]
        });
    }
    let blocks = blocks(content)?;
    if blocks.iter().any(|(t, _)| *t == "tool_result") {
        return Ok(Vec::new());
    }
    let mut parts = Vec::new();
    for (kind, block) in blocks {
        match kind {
            "text" => {
                let t = strip_reminders(block_text(block, "text")?);
                if !t.is_empty() {
                    parts.push(t);
                }
            }
            "image" => parts.push("*[image]*".to_string()),
            _ => {}
        }
    }
    Ok(if parts.is_empty() {
        Vec::new()
    } else {
        vec![entry(EntryKind::User, parts.join("\n\n"), None)]
    })
}

fn assistant_entries(v: &Value, id: &str) -> Shape<Vec<ChatEntry>> {
    let at = timestamp(v);
    let mut entries = Vec::new();
    for (i, (kind, block)) in blocks(content(v)?)?.into_iter().enumerate() {
        let entry_id = if i == 0 {
            id.to_string()
        } else {
            format!("{id}:{i}")
        };
        match kind {
            "text" => {
                let text = block_text(block, "text")?.trim();
                if !text.is_empty() {
                    entries.push(ChatEntry {
                        id: entry_id,
                        kind: EntryKind::Assistant,
                        text: text.to_string(),
                        tool: None,
                        command: None,
                        detail: None,
                        tool_use_id: None,
                        at: at.clone(),
                    });
                }
            }
            "tool_use" => {
                let name = block
                    .get("name")
                    .and_then(Value::as_str)
                    .ok_or_else(|| "tool_use block without a string `name`".to_string())?
                    .to_string();
                let input = block.get("input").unwrap_or(&Value::Null);
                let (text, command, detail) = describe_tool(&name, input);
                entries.push(ChatEntry {
                    id: entry_id,
                    kind: EntryKind::Tool,
                    text,
                    tool: Some(name),
                    command,
                    detail,
                    tool_use_id: block.get("id").and_then(Value::as_str).map(str::to_string),
                    at: at.clone(),
                });
            }
            // Thinking and block types added later are not part of the timeline.
            _ => {}
        }
    }
    Ok(entries)
}

/// A one-line summary of a tool call, its command if it ran one, and its input otherwise.
fn describe_tool(name: &str, input: &Value) -> (String, Option<String>, Option<String>) {
    let field = |key: &str| input.get(key).and_then(Value::as_str).map(str::trim);
    if let Some(cmd) = field("command").filter(|c| !c.is_empty()) {
        let summary = field("description")
            .filter(|d| !d.is_empty())
            .unwrap_or_else(|| first_line(cmd));
        return (shorten(summary, 120), Some(cmd.to_string()), None);
    }
    let summary = [
        "file_path",
        "path",
        "pattern",
        "url",
        "query",
        "description",
        "prompt",
        "skill",
    ]
    .iter()
    .find_map(|k| field(k).filter(|s| !s.is_empty()))
    .map(|s| shorten(first_line(s), 120))
    .unwrap_or_else(|| name.to_string());
    let detail = match input {
        Value::Null => None,
        Value::Object(map) if map.is_empty() => None,
        other => serde_json::to_string_pretty(other).ok(),
    };
    (summary, None, detail)
}

#[cfg(test)]
mod tests {
    use super::*;

    const CWD: &str = "/work/my_app.v2";

    fn line(v: Value) -> String {
        format!("{v}\n")
    }

    fn sample() -> String {
        [
            line(serde_json::json!({"type": "mode", "mode": "x"})),
            line(serde_json::json!({"type": "user", "uuid": "u1", "timestamp": "2026-12-10T01:00:00Z", "cwd": CWD,
                "message": {"role": "user", "content": "Fix the login bug<system-reminder>ignore me</system-reminder>"}})),
            line(serde_json::json!({"type": "assistant", "uuid": "a1",
                "message": {"role": "assistant", "content": [{"type": "thinking", "thinking": "hm"}]}})),
            line(serde_json::json!({"type": "assistant", "uuid": "a2",
                "message": {"role": "assistant", "content": [{"type": "tool_use", "name": "Bash",
                    "input": {"command": "git status", "description": "Show status"}}]}})),
            line(serde_json::json!({"type": "user", "uuid": "r1",
                "message": {"role": "user", "content": [{"type": "tool_result", "content": "clean"}]}})),
            line(serde_json::json!({"type": "assistant", "uuid": "a3",
                "message": {"role": "assistant", "content": [{"type": "tool_use", "name": "Read",
                    "input": {"file_path": "/work/a.ts"}}]}})),
            line(serde_json::json!({"type": "assistant", "uuid": "a4",
                "message": {"role": "assistant", "content": [{"type": "text", "text": "Done. Run `pnpm test`."}]}})),
            line(serde_json::json!({"type": "user", "uuid": "m1", "isMeta": true,
                "message": {"role": "user", "content": "<local-command-caveat>x</local-command-caveat>"}})),
            line(serde_json::json!({"type": "user", "uuid": "b1",
                "message": {"role": "user", "content": "<bash-input>ls -la</bash-input>"}})),
            line(serde_json::json!({"type": "user", "uuid": "b2",
                "message": {"role": "user", "content": "<bash-stdout>total 0</bash-stdout><bash-stderr></bash-stderr>"}})),
            line(serde_json::json!({"type": "user", "uuid": "c1",
                "message": {"role": "user", "content": "<command-name>/review</command-name>\n<command-args>high</command-args>"}})),
            line(serde_json::json!({"type": "user", "uuid": "s1", "isSidechain": true,
                "message": {"role": "user", "content": "subagent prompt"}})),
            line(serde_json::json!({"type": "brand-new-record", "whatever": [1, 2]})),
            line(serde_json::json!({"type": "ai-title", "aiTitle": "Fix login"})),
        ]
        .concat()
    }

    #[test]
    fn parses_prompts_replies_and_commands() {
        let parsed = parse_transcript(&sample(), false).unwrap();
        assert_eq!(parsed.title, "Fix login");
        let got: Vec<(&str, EntryKind, &str, Option<&str>)> = parsed
            .entries
            .iter()
            .map(|e| (e.id.as_str(), e.kind, e.text.as_str(), e.command.as_deref()))
            .collect();
        assert_eq!(
            got,
            vec![
                ("u1", EntryKind::User, "Fix the login bug", None),
                ("a2", EntryKind::Tool, "Show status", Some("git status")),
                ("a3", EntryKind::Tool, "/work/a.ts", None),
                ("a4", EntryKind::Assistant, "Done. Run `pnpm test`.", None),
                ("b1", EntryKind::Shell, "ls -la", Some("ls -la")),
                ("c1", EntryKind::User, "/review high", None),
            ]
        );
        assert_eq!(
            parsed.entries[0].at.as_deref(),
            Some("2026-12-10T01:00:00Z")
        );
        assert_eq!(parsed.entries[1].tool.as_deref(), Some("Bash"));
        assert!(
            parsed.entries[2]
                .detail
                .as_deref()
                .unwrap()
                .contains("file_path")
        );
    }

    #[test]
    fn keeps_prompts_that_only_start_with_an_angle_bracket() {
        let prompt = |id: &str, text: &str| {
            line(
                serde_json::json!({"type": "user", "uuid": id, "message": {"role": "user", "content": text}}),
            )
        };
        let text = [
            prompt("p1", "<Button /> is misaligned"),
            prompt("p2", "<div> overflows its parent"),
            prompt("p3", "<my-widget> never renders"),
            prompt("p4", "<router-link to=\"/\">Home</router-link> is broken"),
            prompt("n1", "<local-command-stdout>done</local-command-stdout>"),
            prompt("n2", "<task-notification>\nfinished\n</task-notification>"),
            prompt(
                "n3",
                "<ide_opened_file>The user opened a.ts</ide_opened_file>",
            ),
        ]
        .concat();
        let parsed = parse_transcript(&text, false).unwrap();
        let ids: Vec<&str> = parsed.entries.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, ["p1", "p2", "p3", "p4"]);
    }

    #[test]
    fn title_falls_back_to_the_first_prompt() {
        let text = line(serde_json::json!({"type": "user", "uuid": "u1",
            "message": {"role": "user", "content": "First line\nsecond line"}}));
        assert_eq!(parse_transcript(&text, false).unwrap().title, "First line");
    }

    #[test]
    fn ignores_a_line_still_being_written() {
        let text = format!("{}{{\"type\":\"user\",\"mess", sample());
        assert_eq!(parse_transcript(&text, false).unwrap().entries.len(), 6);
    }

    #[test]
    fn rejects_known_records_with_an_unexpected_shape() {
        let bad = [
            "not json\n".to_string(),
            "[1, 2]\n".to_string(),
            line(serde_json::json!({"type": "user", "uuid": "x"})),
            line(serde_json::json!({"type": "user", "message": {"content": 42}})),
            line(
                serde_json::json!({"type": "assistant", "message": {"content": [{"text": "no type"}]}}),
            ),
            line(
                serde_json::json!({"type": "assistant", "message": {"content": [{"type": "text", "text": 1}]}}),
            ),
            line(
                serde_json::json!({"type": "assistant", "message": {"content": [{"type": "tool_use"}]}}),
            ),
            line(serde_json::json!({"type": "ai-title"})),
        ];
        for b in bad {
            let text = format!("{}{b}", sample());
            let err = parse_transcript(&text, false).err();
            assert!(
                err.as_deref().is_some_and(|e| e.starts_with("line 15:")),
                "{b} -> {err:?}"
            );
        }
    }

    #[test]
    fn encodes_cwd_like_claude_code() {
        assert_eq!(encode_cwd("/Users/me/.claude"), "-Users-me--claude");
        assert_eq!(encode_cwd(CWD), "-work-my-app-v2");
    }

    #[test]
    fn lists_and_reads_transcripts_and_hides_broken_ones() {
        let root = tempfile::tempdir().unwrap();
        let store = ClaudeStore::new(root.path().to_path_buf());
        let roots = [ChatRoot {
            path: CWD.into(),
            worktree: None,
        }];
        assert!(store.list(&roots, 10).unwrap().is_empty());

        let dir = root.path().join("projects").join(encode_cwd(CWD));
        fs::create_dir_all(&dir).unwrap();
        let id = "11111111-2222-3333-4444-555555555555";
        let broken = "66666666-2222-3333-4444-555555555555";
        fs::write(dir.join(format!("{id}.jsonl")), sample()).unwrap();
        fs::write(
            dir.join(format!("{broken}.jsonl")),
            format!("{}oops\n", sample()),
        )
        .unwrap();
        fs::write(dir.join("empty.jsonl"), "{\"type\":\"mode\"}\n").unwrap();
        fs::write(dir.join("notes.txt"), "x").unwrap();

        let list = store.list(&roots, 10).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].chat.id, id);
        assert_eq!(list[0].title, "Fix login");
        assert_eq!(list[0].place, None);

        let first = store.read(CWD, id, None).unwrap().unwrap();
        assert_eq!(first.entries.len(), 6);
        assert!(store.read(CWD, id, Some(first.size)).unwrap().is_none());
        assert!(matches!(
            store.read(CWD, broken, None),
            Err(NgyError::Unsupported(_))
        ));
        assert!(matches!(
            store.read(CWD, "../../etc/passwd", None),
            Err(NgyError::InvalidInput(_))
        ));
        assert!(matches!(
            store.read(CWD, "00000000-0000-0000-0000-000000000000", None),
            Err(NgyError::NotFound(_))
        ));
    }

    #[test]
    fn reads_only_what_was_appended() {
        use std::io::Write;
        let root = tempfile::tempdir().unwrap();
        let store = ClaudeStore::new(root.path().to_path_buf());
        let dir = root.path().join("projects").join(encode_cwd(CWD));
        fs::create_dir_all(&dir).unwrap();
        let id = "77777777-2222-3333-4444-555555555555";
        let path = dir.join(format!("{id}.jsonl"));
        fs::write(&path, sample()).unwrap();
        let append = |text: &str| {
            fs::OpenOptions::new()
                .append(true)
                .open(&path)
                .unwrap()
                .write_all(text.as_bytes())
                .unwrap();
        };
        let reply = |uuid: &str, text: &str| {
            line(serde_json::json!({"type": "assistant", "uuid": uuid,
                "message": {"role": "assistant", "content": [{"type": "text", "text": text}]}}))
        };

        let first = store.read(CWD, id, None).unwrap().unwrap();
        assert_eq!((first.from, first.entries.len()), (0, 6));

        // A line added: only its entry comes back, after the six the caller has.
        append(&reply("r1", "One more"));
        let next = store.read(CWD, id, Some(first.size)).unwrap().unwrap();
        assert_eq!(next.from, 6);
        assert_eq!(
            next.entries
                .iter()
                .map(|e| e.text.as_str())
                .collect::<Vec<_>>(),
            ["One more"]
        );
        assert_eq!(next.title, first.title);

        // A line still being written is not read, and does not count as a change.
        let whole = reply("r2", "Being written");
        let (start, rest) = whole.split_at(20);
        append(start);
        assert!(store.read(CWD, id, Some(next.size)).unwrap().is_none());
        append(rest);
        let done = store.read(CWD, id, Some(next.size)).unwrap().unwrap();
        assert_eq!((done.from, done.entries.len()), (7, 1));

        // A caller with a size it was never sent gets everything.
        let all = store.read(CWD, id, Some(3)).unwrap().unwrap();
        assert_eq!((all.from, all.entries.len()), (0, 8));
        let fresh = store.read(CWD, id, None).unwrap().unwrap();
        assert_eq!((fresh.from, fresh.entries.len()), (0, 8));

        // A file rewritten instead of appended to is read again from the start.
        let rewritten = [
            reply("x1", "Started over"),
            reply("x2", "padding ".repeat(200).as_str()),
        ]
        .concat();
        fs::write(&path, rewritten).unwrap();
        let over = store.read(CWD, id, Some(done.size)).unwrap().unwrap();
        assert_eq!(over.from, 0);
        assert_eq!(over.entries[0].text, "Started over");
        assert_eq!(over.entries.len(), 2);

        // A broken line appended hides the conversation, as a broken file does.
        append("oops\n");
        assert!(matches!(
            store.read(CWD, id, Some(over.size)),
            Err(NgyError::Unsupported(_))
        ));
    }

    /// A transcript started in `cwd`, stored where Claude Code would put it.
    fn write_chat(root: &Path, cwd: &str, id: &str) {
        let dir = root.join("projects").join(encode_cwd(cwd));
        fs::create_dir_all(&dir).unwrap();
        let text = line(serde_json::json!({"type": "user", "uuid": "u", "cwd": cwd,
            "message": {"role": "user", "content": format!("hello from {cwd}")}}));
        fs::write(dir.join(format!("{id}.jsonl")), text).unwrap();
    }

    #[test]
    fn lists_chats_of_subfolders_and_worktrees_but_not_look_alike_folders() {
        let root = tempfile::tempdir().unwrap();
        let store = ClaudeStore::new(root.path().to_path_buf());
        write_chat(root.path(), "/w/app", "a-1");
        write_chat(root.path(), "/w/app/web/src", "a-2");
        write_chat(root.path(), "/w/app-wt", "a-3");
        write_chat(root.path(), "/w/app-wt/api", "a-4");
        // `/w/app-old` encodes like a subfolder of `/w/app` but is not one.
        write_chat(root.path(), "/w/app-old", "a-5");
        let roots = [
            ChatRoot {
                path: "/w/app".into(),
                worktree: None,
            },
            ChatRoot {
                path: "/w/app-wt".into(),
                worktree: Some("app-wt".into()),
            },
        ];
        let mut got: Vec<(String, Option<String>, bool, String)> = store
            .list(&roots, 10)
            .unwrap()
            .into_iter()
            .map(|c| (c.chat.id, c.place, c.worktree, c.chat.cwd))
            .collect();
        got.sort();
        assert_eq!(
            got,
            vec![
                ("a-1".into(), None, false, "/w/app".into()),
                (
                    "a-2".into(),
                    Some("web/src".into()),
                    false,
                    "/w/app/web/src".into()
                ),
                (
                    "a-3".into(),
                    Some("app-wt".into()),
                    true,
                    "/w/app-wt".into()
                ),
                (
                    "a-4".into(),
                    Some("app-wt/api".into()),
                    true,
                    "/w/app-wt/api".into()
                ),
            ]
        );
        // A chat is found even when asked for with another folder.
        assert!(store.read("/elsewhere", "a-2", None).unwrap().is_some());
    }

    #[test]
    fn shows_tool_paths_relative_to_the_chat_or_home() {
        let home = Some("/Users/me");
        assert_eq!(relative_path("/w/app/src/a.ts", "/w/app", home), "src/a.ts");
        assert_eq!(relative_path("/w/app", "/w/app/", home), ".");
        assert_eq!(
            relative_path("/w/apple/a.ts", "/w/app", home),
            "/w/apple/a.ts"
        );
        assert_eq!(
            relative_path("/Users/me/.claude/x.md", "/w/app", home),
            "~/.claude/x.md"
        );
        assert_eq!(relative_path("git status", "/w/app", home), "git status");
        assert_eq!(relative_path("/a", "", None), "/a");
    }

    #[test]
    fn finds_descendants_nearest_first() {
        let table = [(10, 1), (11, 10), (12, 11), (13, 10), (20, 1), (10, 12)]
            .map(|(pid, ppid)| proc(pid, ppid, 100, "x"));
        assert_eq!(descendants(&table, 10), vec![11, 13, 12]);
        assert!(descendants(&table, 99).is_empty());
    }

    fn proc(pid: u32, ppid: u32, elapsed: u64, command: &str) -> Proc {
        Proc {
            pid,
            ppid,
            elapsed,
            command: command.into(),
        }
    }

    #[test]
    fn reads_ps_rows() {
        let table = parse_ps(
            "  89041 89027       01:09 claude\n\
             89663 89041       00:03 /bin/zsh -c eval 'a  b'\n\
             1 0 3-04:05:06 /sbin/launchd\n\
             garbage\n\
             12 1 xx:yy broken\n\
             13 1 00:05\n\
             14 1 00:05 \n",
        );
        assert_eq!(
            table,
            vec![
                proc(89041, 89027, 69, "claude"),
                proc(89663, 89041, 3, "/bin/zsh -c eval 'a  b'"),
                proc(1, 0, 3 * 86_400 + 4 * 3600 + 5 * 60 + 6, "/sbin/launchd"),
            ]
        );
    }

    #[cfg(unix)]
    #[test]
    fn reads_the_real_process_table() {
        let me = std::process::id();
        let table = process_table();
        let mine = table
            .iter()
            .find(|p| p.pid == me)
            .expect("this process is listed");
        assert!(!mine.command.is_empty());
        assert!(mine.ppid > 0);
    }

    #[test]
    fn reads_elapsed_times() {
        assert_eq!(parse_etime("00:07"), Some(7));
        assert_eq!(parse_etime("12:07"), Some(727));
        assert_eq!(parse_etime("01:02:03"), Some(3723));
        assert_eq!(parse_etime("2-00:00:01"), Some(172_801));
        assert_eq!(parse_etime("7"), None);
        assert_eq!(parse_etime("a:b"), None);
        assert_eq!(parse_etime(""), None);
    }

    #[test]
    fn spots_shells() {
        assert!(is_shell("/bin/zsh -c source x"));
        assert!(is_shell("-zsh"));
        assert!(is_shell("bash"));
        assert!(!is_shell("/usr/bin/python3 s.py"));
        assert!(!is_shell("zshell"));
        assert!(!is_shell(""));
    }

    #[test]
    fn lists_commands_run_below_a_shell() {
        let table = [
            proc(100, 1, 600, "claude"),
            // Claude Code's own helpers: started directly, not through a shell. An MCP server
            // can start late, when Claude Code restarts it.
            proc(101, 100, 598, "bun run start"),
            proc(102, 101, 598, "bun server.ts"),
            proc(103, 100, 40, "node mcp-server.js"),
            proc(104, 103, 40, "node child.js"),
            // Two commands: one through a shell, one started by the shell it started.
            proc(
                110,
                100,
                90,
                "/bin/zsh -c source snap && eval 'python s.py'",
            ),
            proc(111, 110, 90, "/usr/bin/python3 s.py"),
            proc(112, 111, 80, "ffmpeg -i a b"),
            // Claude Code keeping the Mac awake.
            proc(105, 100, 400, "caffeinate -i -t 300"),
            proc(120, 100, 30, "/bin/zsh -c eval 'sleep 5'"),
            proc(121, 120, 30, "/bin/zsh -c eval 'sleep 5'"),
            proc(122, 121, 30, "sleep 5"),
            // Not under Claude Code.
            proc(200, 1, 5, "other"),
        ];
        let tasks = background_tasks(&table, 100);
        let seen: Vec<_> = tasks.iter().map(|t| (t.pid, t.elapsed_secs)).collect();
        assert_eq!(seen, vec![(111, 90), (122, 30)]);
        assert_eq!(tasks[0].command, "/usr/bin/python3 s.py");
    }

    #[test]
    fn names_the_paths_that_are_gone() {
        let dir = tempfile::tempdir().unwrap();
        let here = dir.path().join("s.py");
        fs::write(&here, "").unwrap();
        let gone = dir.path().join("gone.py");
        let paths = [
            here.to_string_lossy().into_owned(),
            gone.to_string_lossy().into_owned(),
            "relative.py".to_string(),
            "bad\0path".to_string(),
            // Absolute, so it is looked at: an error that is not "not found" is not "gone".
            "/bad\0path".to_string(),
        ];
        assert_eq!(
            missing_paths(&paths),
            vec![gone.to_string_lossy().into_owned()]
        );
        assert!(missing_paths(&[]).is_empty());
        let many: Vec<String> = (0..200).map(|i| format!("/no/such/{i}")).collect();
        assert_eq!(missing_paths(&many).len(), MAX_PATHS);
    }

    #[test]
    fn lists_a_command_started_right_after_claude_code() {
        // `claude "npm run dev"`: the command starts 4 s into the session and runs for an hour.
        let table = [
            proc(100, 1, 3600, "claude"),
            proc(110, 100, 3596, "/bin/zsh -c eval 'npm run dev'"),
            proc(111, 110, 3596, "npm run dev"),
        ];
        let tasks = background_tasks(&table, 100);
        assert_eq!(tasks.iter().map(|t| t.pid).collect::<Vec<_>>(), vec![111]);
    }

    #[test]
    fn lists_nothing_it_cannot_read() {
        // A shell with nothing below it: what it runs is unknown, so it is left out.
        let table = [
            proc(100, 1, 600, "claude"),
            proc(110, 100, 30, "/bin/zsh -c eval 'while true; do :; done'"),
        ];
        assert!(background_tasks(&table, 100).is_empty());
        // The process is gone, or `ps` listed nothing.
        assert!(background_tasks(&table, 999).is_empty());
        assert!(background_tasks(&[], 100).is_empty());
    }

    #[test]
    fn keeps_command_lines_short_and_the_list_bounded() {
        let mut table = vec![
            proc(100, 1, 600, "claude"),
            proc(150, 100, 20, "/bin/zsh -c eval 'many'"),
        ];
        for i in 0..30 {
            table.push(proc(200 + i, 150, 20, &"é".repeat(1000)));
        }
        let tasks = background_tasks(&table, 100);
        assert_eq!(tasks.len(), MAX_TASKS);
        assert_eq!(tasks[0].command.chars().count(), MAX_COMMAND_CHARS);
    }

    #[test]
    fn reads_the_chat_a_process_runs() {
        let root = tempfile::tempdir().unwrap();
        let sessions = root.path().join("sessions");
        fs::create_dir_all(&sessions).unwrap();
        fs::write(
            sessions.join("42.json"),
            r#"{"pid":42,"sessionId":"abc-1","cwd":"/work"}"#,
        )
        .unwrap();
        fs::write(
            sessions.join("43.json"),
            r#"{"pid":43,"sessionId":"../x","cwd":"/work"}"#,
        )
        .unwrap();
        fs::write(sessions.join("45.json"), "{not json").unwrap();
        let store = ClaudeStore::new(root.path().to_path_buf());
        assert_eq!(
            store.running_chat(42),
            Some(ChatRef {
                provider: Provider::Claude,
                id: "abc-1".into(),
                cwd: "/work".into()
            })
        );
        assert_eq!(store.running_chat(43), None);
        assert_eq!(store.running_chat(44), None);
        assert_eq!(store.running_chat(45), None);
    }

    fn agent(id: &str, parent: Option<&str>) -> AgentSummary {
        AgentSummary {
            id: id.into(),
            agent_type: "general-purpose".into(),
            description: id.into(),
            tool_use_id: None,
            state: AgentState::Running,
            depth: if parent.is_some() { 2 } else { 1 },
            parent_id: parent.map(str::to_string),
            started_at: None,
            updated_at: 0,
        }
    }

    #[test]
    fn lists_subagents_under_the_agent_that_started_them() {
        // In start order: A and B start, then A starts C, then B starts D.
        let ids = |list: Vec<AgentSummary>| list.into_iter().map(|a| a.id).collect::<Vec<_>>();
        let started = vec![
            agent("a", None),
            agent("b", None),
            agent("c", Some("a")),
            agent("d", Some("b")),
            agent("e", Some("gone")),
        ];
        assert_eq!(ids(tree_order(started)), ["a", "c", "b", "d", "e"]);
        // A parent cycle does not lose anyone.
        let cycle = vec![
            agent("x", Some("y")),
            agent("y", Some("x")),
            agent("z", None),
        ];
        assert_eq!(ids(tree_order(cycle)), ["z", "x", "y"]);
    }

    #[test]
    fn lists_and_reads_subagents() {
        let root = tempfile::tempdir().unwrap();
        let store = ClaudeStore::new(root.path().to_path_buf());
        let id = "11111111-2222-3333-4444-555555555555";
        let dir = root.path().join("projects").join(encode_cwd(CWD));
        fs::create_dir_all(&dir).unwrap();
        // The parent calls the Agent tool; its own subagent records are not shown in it.
        let parent = [
            sample(),
            line(serde_json::json!({"type": "assistant", "uuid": "a9",
                "message": {"role": "assistant", "content": [{"type": "tool_use", "id": "toolu_A", "name": "Agent",
                    "input": {"description": "Review the frontend", "prompt": "Look at apps/src"}}]}})),
        ]
        .concat();
        fs::write(dir.join(format!("{id}.jsonl")), parent).unwrap();
        assert!(store.agents(CWD, id).unwrap().is_empty());

        let agents = dir.join(id).join("subagents");
        fs::create_dir_all(&agents).unwrap();
        fs::write(
            agents.join("agent-abc1.meta.json"),
            r#"{"agentType":"general-purpose","description":"Review the frontend","toolUseId":"toolu_A","spawnDepth":1}"#,
        )
        .unwrap();
        fs::write(
            agents.join("agent-abc1.jsonl"),
            [
                line(serde_json::json!({"type": "user", "uuid": "s1", "isSidechain": true,
                    "timestamp": "2026-12-10T02:00:00Z", "cwd": CWD,
                    "message": {"role": "user", "content": "Look at apps/src"}})),
                line(serde_json::json!({"type": "assistant", "uuid": "s2", "isSidechain": true,
                    "message": {"role": "assistant", "content": [{"type": "tool_use", "id": "toolu_B",
                        "name": "Read", "input": {"file_path": format!("{CWD}/apps/src/main.tsx")}}]}})),
            ]
            .concat(),
        )
        .unwrap();
        fs::write(
            agents.join("agent-def2.meta.json"),
            r#"{"agentType":"Explore","description":"Find the store","finished":true,"spawnDepth":2,"parentAgentId":"abc1"}"#,
        )
        .unwrap();
        // Broken and unrelated files are left out.
        fs::write(agents.join("agent-bad3.meta.json"), "{").unwrap();
        fs::write(agents.join("notes.txt"), "x").unwrap();

        let list = store.agents(CWD, id).unwrap();
        let got: Vec<_> = list
            .iter()
            .map(|a| (a.id.as_str(), a.state, a.depth, a.tool_use_id.as_deref()))
            .collect();
        // An agent with no transcript yet was just started: it sorts last, not first.
        assert_eq!(
            got,
            [
                ("abc1", AgentState::Running, 1, Some("toolu_A")),
                ("def2", AgentState::Done, 2, None),
            ]
        );
        assert_eq!(list[0].started_at.as_deref(), Some("2026-12-10T02:00:00Z"));
        assert_eq!(list[1].parent_id.as_deref(), Some("abc1"));

        // The parent's Agent call carries the id the subagent names.
        let main = store.read(CWD, id, None).unwrap().unwrap();
        let call = main
            .entries
            .iter()
            .find(|e| e.tool.as_deref() == Some("Agent"))
            .unwrap();
        assert_eq!(call.tool_use_id.as_deref(), Some("toolu_A"));

        let sub = store.read_agent(CWD, id, "abc1", None).unwrap().unwrap();
        let entries: Vec<_> = sub
            .entries
            .iter()
            .map(|e| (e.kind, e.text.as_str()))
            .collect();
        assert_eq!(
            entries,
            [
                (EntryKind::User, "Look at apps/src"),
                (EntryKind::Tool, "apps/src/main.tsx")
            ]
        );
        assert!(
            store
                .read_agent(CWD, id, "abc1", Some(sub.size))
                .unwrap()
                .is_none()
        );
        assert!(matches!(
            store.read_agent(CWD, id, "../x", None),
            Err(NgyError::InvalidInput(_))
        ));
        assert!(matches!(
            store.read_agent(CWD, id, "def2", None),
            Err(NgyError::NotFound(_))
        ));
    }

    #[test]
    fn shortens_on_char_boundaries() {
        assert_eq!(shorten("  héllo wörld ", 5), "héllo…");
        assert_eq!(shorten("short", 10), "short");
    }
}
