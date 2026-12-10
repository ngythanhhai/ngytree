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
    /// RFC 3339 time the entry was written.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatTranscript {
    /// Size of the file that was read. Pass it back to skip unchanged reads.
    pub size: u64,
    pub title: String,
    pub entries: Vec<ChatEntry>,
}

/// A terminal session and the conversation running inside it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatLink {
    pub session: u32,
    pub chat: ChatRef,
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

    /// Conversations started in `cwd`, most recently written first. Transcripts
    /// that cannot be read, or hold no conversation, are left out.
    pub fn list(&self, cwd: &str, limit: usize) -> Result<Vec<ChatSummary>> {
        let Some(dir) = self.project_dir(cwd) else {
            return Ok(Vec::new());
        };
        let mut files: Vec<(PathBuf, String, u64, u64)> = fs::read_dir(&dir)
            .map_err(|e| NgyError::from_io(&dir, &e))?
            .flatten()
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
        Ok(files
            .into_iter()
            .filter_map(|(path, id, updated_at, size)| {
                let title = cached_title(&path, size)?;
                Some(ChatSummary {
                    chat: ChatRef {
                        provider: Provider::Claude,
                        id,
                        cwd: cwd.to_string(),
                    },
                    title,
                    updated_at,
                })
            })
            .take(limit)
            .collect())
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
            .project_dir(cwd)
            .map(|d| d.join(format!("{id}.jsonl")))
            .filter(|p| p.is_file())
            .ok_or_else(|| NgyError::NotFound(format!("No transcript for chat {id}")))?;
        let size = fs::metadata(&path)
            .map_err(|e| NgyError::from_io(&path, &e))?
            .len();
        if known_size == Some(size) {
            return Ok(None);
        }
        let parsed = read_transcript(&path).ok_or_else(|| {
            NgyError::Unsupported(format!("Chat {id} could not be read; see the log"))
        })?;
        Ok(Some(ChatTranscript {
            size,
            title: parsed.title,
            entries: parsed.entries,
        }))
    }

    /// Finds Claude Code running under each `(session, shell pid)` pair.
    pub fn links(&self, shells: &[(u32, u32)]) -> Vec<ChatLink> {
        if shells.is_empty() {
            return Vec::new();
        }
        let tree = process_tree();
        shells
            .iter()
            .filter_map(|&(session, pid)| {
                descendants(&tree, pid)
                    .into_iter()
                    .find_map(|child| self.running_chat(child))
                    .map(|chat| ChatLink { session, chat })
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

/// `ps` output as `(pid, parent pid)` pairs. Empty where `ps` is unavailable.
fn process_tree() -> Vec<(u32, u32)> {
    if cfg!(windows) {
        return Vec::new();
    }
    let out = match std::process::Command::new("ps")
        .args(["-A", "-o", "pid=", "-o", "ppid="])
        .output()
    {
        Ok(out) => out,
        Err(e) => {
            warn_once(format!("Could not list processes with ps: {e}"));
            return Vec::new();
        }
    };
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| {
            let mut parts = line.split_whitespace();
            Some((parts.next()?.parse().ok()?, parts.next()?.parse().ok()?))
        })
        .collect()
}

/// Every process below `root`, nearest first.
fn descendants(tree: &[(u32, u32)], root: u32) -> Vec<u32> {
    let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
    for &(pid, ppid) in tree {
        children.entry(ppid).or_default().push(pid);
    }
    let mut seen = HashSet::from([root]);
    let mut found = Vec::new();
    let mut queue = VecDeque::from([root]);
    while let Some(pid) = queue.pop_front() {
        for &child in children.get(&pid).map(Vec::as_slice).unwrap_or_default() {
            if seen.insert(child) {
                found.push(child);
                queue.push_back(child);
            }
        }
    }
    found
}

/// Reads and parses a transcript, logging why when it cannot.
fn read_transcript(path: &Path) -> Option<Parsed> {
    let parsed = fs::read_to_string(path)
        .map_err(|e| e.to_string())
        .and_then(|text| parse_transcript(&text));
    parsed
        .map_err(|e| warn_once(format!("{}: {e}", path.display())))
        .ok()
}

/// Titles keyed by transcript path and size, so a list does not re-read
/// unchanged files. `None` marks a transcript that is hidden.
type TitleCache = HashMap<PathBuf, (u64, Option<String>)>;
static TITLES: Mutex<Option<TitleCache>> = Mutex::new(None);

fn cached_title(path: &Path, size: u64) -> Option<String> {
    if let Ok(cache) = TITLES.lock()
        && let Some((cached_size, title)) = cache.as_ref().and_then(|c| c.get(path))
        && *cached_size == size
    {
        return title.clone();
    }
    let title = read_transcript(path)
        .filter(|p| !p.entries.is_empty())
        .map(|p| p.title);
    if let Ok(mut cache) = TITLES.lock() {
        cache
            .get_or_insert_with(HashMap::new)
            .insert(path.to_path_buf(), (size, title.clone()));
    }
    title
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
}

type Shape<T> = std::result::Result<T, String>;

fn parse_transcript(text: &str) -> Shape<Parsed> {
    // The agent may be writing the last line right now: only read whole lines.
    let complete = if text.ends_with('\n') {
        text
    } else {
        text.rsplit_once('\n').map_or("", |(done, _)| done)
    };
    let mut entries = Vec::new();
    let mut ai_title = None;
    for (index, line) in complete.lines().enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        let at_line = |e: String| format!("line {}: {e}", index + 1);
        let v: Value =
            serde_json::from_str(line).map_err(|e| at_line(format!("not JSON ({e})")))?;
        if !v.is_object() {
            return Err(at_line("not a JSON object".into()));
        }
        if v.get("isSidechain").and_then(Value::as_bool) == Some(true) {
            continue;
        }
        let id = v.get("uuid").and_then(Value::as_str).unwrap_or_default();
        match v.get("type").and_then(Value::as_str) {
            Some("ai-title") => {
                let title = v
                    .get("aiTitle")
                    .and_then(Value::as_str)
                    .ok_or_else(|| at_line("ai-title without a string `aiTitle`".into()))?;
                ai_title = Some(title.to_string());
            }
            Some("user") => entries.extend(user_entries(&v, id).map_err(at_line)?),
            Some("assistant") => entries.extend(assistant_entries(&v, id).map_err(at_line)?),
            _ => {}
        }
    }
    let title = ai_title
        .or_else(|| {
            entries
                .iter()
                .find(|e| e.kind == EntryKind::User)
                .map(|e| first_line(&e.text).to_string())
        })
        .map_or_else(|| "Untitled".to_string(), |t| shorten(&t, TITLE_CHARS));
    Ok(Parsed { title, entries })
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
        if text.trim_start().starts_with('<') && tagged(text, "system-reminder").is_none() {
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
            line(serde_json::json!({"type": "user", "uuid": "u1", "timestamp": "2026-12-10T01:00:00Z",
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
        let parsed = parse_transcript(&sample()).unwrap();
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
    fn title_falls_back_to_the_first_prompt() {
        let text = line(serde_json::json!({"type": "user", "uuid": "u1",
            "message": {"role": "user", "content": "First line\nsecond line"}}));
        assert_eq!(parse_transcript(&text).unwrap().title, "First line");
    }

    #[test]
    fn ignores_a_line_still_being_written() {
        let text = format!("{}{{\"type\":\"user\",\"mess", sample());
        assert_eq!(parse_transcript(&text).unwrap().entries.len(), 6);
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
            let err = parse_transcript(&text).err();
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
        assert!(store.list(CWD, 10).unwrap().is_empty());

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

        let list = store.list(CWD, 10).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].chat.id, id);
        assert_eq!(list[0].title, "Fix login");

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
    fn finds_descendants_nearest_first() {
        let tree = [(10, 1), (11, 10), (12, 11), (13, 10), (20, 1), (10, 12)];
        assert_eq!(descendants(&tree, 10), vec![11, 13, 12]);
        assert!(descendants(&tree, 99).is_empty());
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

    #[test]
    fn shortens_on_char_boundaries() {
        assert_eq!(shorten("  héllo wörld ", 5), "héllo…");
        assert_eq!(shorten("short", 10), "short");
    }
}
