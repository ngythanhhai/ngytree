//! Git queries and the few writes the Changes view makes (stage, unstage,
//! commit), done by running the `git` CLI.

use crate::encoding::{self, FileContent};
use crate::fs as ngyfs;
use ngytree_shared::{NgyError, Result};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ChangeKind {
    Modified,
    Added,
    Deleted,
    Renamed,
    Untracked,
    Conflicted,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct GitEntry {
    /// Path relative to the repo root the UI opened, using `/`.
    pub path: String,
    pub kind: ChangeKind,
    /// The change is (at least partly) staged.
    pub staged: bool,
    /// The staged change, from the index column; `None` when nothing is staged.
    pub index: Option<ChangeKind>,
    /// The change not staged yet, from the working-tree column: also untracked
    /// and conflicted files. `None` when everything is staged.
    pub worktree: Option<ChangeKind>,
    /// The path before a staged rename or copy, relative like `path`.
    pub original: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
pub struct GitStatus {
    pub is_repo: bool,
    pub branch: Option<String>,
    pub detached: bool,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub entries: Vec<GitEntry>,
    /// Staged changes outside the opened folder (when it is a folder inside a
    /// repo): a commit takes them too, though the view does not list them.
    pub staged_elsewhere: u32,
}

/// A `git` command ready to run in `dir`, set up the way every call here runs it.
pub(crate) fn git_command(dir: &Path, args: &[&str]) -> Result<Command> {
    // A missing folder also makes `Command` report NotFound, so check it first.
    if !dir.is_dir() {
        return Err(NgyError::NotFound(format!(
            "{} is not a folder",
            dir.display()
        )));
    }
    let mut command = Command::new("git");
    command
        .arg("--no-optional-locks")
        .args(["-c", "core.quotepath=false"])
        .args(args)
        .current_dir(dir)
        .env("LC_ALL", "C")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null());
    Ok(command)
}

/// Turns the error of starting git into ours.
pub(crate) fn spawn_error(e: std::io::Error) -> NgyError {
    match e.kind() {
        std::io::ErrorKind::NotFound => NgyError::Git("git is not installed or not on PATH".into()),
        _ => NgyError::Git(e.to_string()),
    }
}

pub(crate) fn git(dir: &Path, args: &[&str]) -> Result<Output> {
    git_command(dir, args)?.output().map_err(spawn_error)
}

pub(crate) fn stderr_of(out: &Output) -> String {
    String::from_utf8_lossy(&out.stderr).trim().to_string()
}

/// Status of the repo containing `root`. A folder outside any repo yields
/// `is_repo: false` rather than an error.
pub fn status(root: &Path) -> Result<GitStatus> {
    let prefix_out = git(root, &["rev-parse", "--show-prefix"])?;
    if !prefix_out.status.success() {
        let err = stderr_of(&prefix_out);
        if err.contains("not a git repository") {
            return Ok(GitStatus::default());
        }
        return Err(NgyError::Git(err));
    }
    let prefix = String::from_utf8_lossy(&prefix_out.stdout)
        .trim_end()
        .to_string();
    let out = git(
        root,
        &[
            "status",
            "--porcelain=v2",
            "--branch",
            "-z",
            "--untracked-files=all",
        ],
    )?;
    if !out.status.success() {
        return Err(NgyError::Git(stderr_of(&out)));
    }
    Ok(parse_status(&String::from_utf8_lossy(&out.stdout), &prefix))
}

/// A local branch, for the list in the Git view.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Branch {
    pub name: String,
    /// The branch `HEAD` is on.
    pub current: bool,
    pub upstream: Option<String>,
    /// Commits it has that its upstream has not, and the other way round. 0 with no upstream.
    pub ahead: u32,
    pub behind: u32,
    /// It had an upstream, which is gone (deleted on the remote).
    pub gone: bool,
    /// When its latest commit was made, in seconds since the epoch.
    pub committed: i64,
    /// First line of its latest commit's message.
    pub subject: String,
}

/// Local branches of the repo containing `root`, newest commit first. Empty outside a repo.
pub fn branches(root: &Path) -> Result<Vec<Branch>> {
    let out = git(
        root,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(HEAD)%1f%(refname:short)%1f%(upstream:short)%1f%(upstream:track)%1f%(committerdate:unix)%1f%(subject)",
            "refs/heads",
        ],
    )?;
    if !out.status.success() {
        let err = stderr_of(&out);
        if err.contains("not a git repository") {
            return Ok(Vec::new());
        }
        return Err(NgyError::Git(err));
    }
    Ok(parse_branches(&String::from_utf8_lossy(&out.stdout)))
}

/// Reads `branches`' output: one branch per line, fields separated by `\x1f`.
pub fn parse_branches(stdout: &str) -> Vec<Branch> {
    stdout
        .lines()
        .filter_map(|line| {
            let mut fields = line.splitn(6, '\x1f');
            let head = fields.next()?;
            let name = fields.next().filter(|n| !n.is_empty())?;
            let upstream = fields.next().filter(|u| !u.is_empty());
            let track = fields.next().unwrap_or_default();
            let committed = fields.next().and_then(|t| t.parse().ok()).unwrap_or(0);
            let subject = fields.next().unwrap_or_default();
            // `[ahead 1, behind 2]`, `[ahead 3]`, `[gone]`, or nothing when level.
            let count = |word: &str| {
                track
                    .trim_matches(['[', ']'])
                    .split(", ")
                    .find_map(|part| part.strip_prefix(word)?.trim().parse().ok())
                    .unwrap_or(0)
            };
            Some(Branch {
                name: name.to_string(),
                current: head == "*",
                upstream: upstream.map(str::to_string),
                ahead: count("ahead"),
                behind: count("behind"),
                gone: track.contains("gone"),
                committed,
                subject: subject.to_string(),
            })
        })
        .collect()
}

/// Folders of every worktree of the repo containing `root`, the main one
/// first. Empty outside a repo.
pub fn worktrees(root: &Path) -> Result<Vec<PathBuf>> {
    let out = git(root, &["worktree", "list", "--porcelain"])?;
    if !out.status.success() {
        let err = stderr_of(&out);
        if err.contains("not a git repository") {
            return Ok(Vec::new());
        }
        return Err(NgyError::Git(err));
    }
    Ok(parse_worktrees(&String::from_utf8_lossy(&out.stdout)))
}

pub fn parse_worktrees(stdout: &str) -> Vec<PathBuf> {
    stdout
        .lines()
        .filter_map(|line| line.strip_prefix("worktree "))
        .map(PathBuf::from)
        .collect()
}

fn kind_from_xy(x: char, y: char) -> ChangeKind {
    if x == 'U' || y == 'U' || (x == 'A' && y == 'A') || (x == 'D' && y == 'D') {
        return ChangeKind::Conflicted;
    }
    // Prefer the working-tree column, fall back to the index column.
    let c = if y != '.' { y } else { x };
    match c {
        'A' | 'C' => ChangeKind::Added,
        'D' => ChangeKind::Deleted,
        'R' => ChangeKind::Renamed,
        _ => ChangeKind::Modified,
    }
}

/// The index and working-tree sides of one status entry.
struct Columns<'a> {
    index: Option<ChangeKind>,
    worktree: Option<ChangeKind>,
    original: Option<&'a str>,
}

impl Columns<'_> {
    fn unstaged(kind: ChangeKind) -> Self {
        Columns {
            index: None,
            worktree: Some(kind),
            original: None,
        }
    }
}

fn kind_of_column(c: char) -> Option<ChangeKind> {
    match c {
        '.' => None,
        'A' | 'C' => Some(ChangeKind::Added),
        'D' => Some(ChangeKind::Deleted),
        'R' => Some(ChangeKind::Renamed),
        _ => Some(ChangeKind::Modified),
    }
}

/// The two sides of an ordinary entry. A conflict (`AA`, `DD`) is unstaged only.
fn columns(x: char, y: char, original: Option<&str>) -> Columns<'_> {
    if kind_from_xy(x, y) == ChangeKind::Conflicted {
        return Columns::unstaged(ChangeKind::Conflicted);
    }
    Columns {
        index: kind_of_column(x),
        worktree: kind_of_column(y),
        original: original.filter(|_| x == 'R' || x == 'C'),
    }
}

/// Parses `git status --porcelain=v2 --branch -z`. `prefix` is the opened
/// folder's path inside the repo (`""` or `"sub/dir/"`); entries outside it are dropped.
pub fn parse_status(stdout: &str, prefix: &str) -> GitStatus {
    let mut st = GitStatus {
        is_repo: true,
        ..GitStatus::default()
    };
    let push = |st: &mut GitStatus, path: &str, kind: ChangeKind, columns: Columns| {
        let Some(rel) = path.strip_prefix(prefix) else {
            if columns.index.is_some() {
                st.staged_elsewhere += 1;
            }
            return;
        };
        st.entries.push(GitEntry {
            path: rel.to_string(),
            kind,
            staged: columns.index.is_some(),
            index: columns.index,
            worktree: columns.worktree,
            // An old path outside the opened folder is not shown; unstaging finds it again.
            original: columns
                .original
                .and_then(|o| o.strip_prefix(prefix))
                .map(str::to_string),
        });
    };
    let mut tokens = stdout.split('\0');
    while let Some(tok) = tokens.next() {
        let Some(first) = tok.chars().next() else {
            continue;
        };
        if let Some(header) = tok.strip_prefix("# ") {
            let mut parts = header.splitn(2, ' ');
            match (parts.next(), parts.next()) {
                (Some("branch.head"), Some("(detached)")) => st.detached = true,
                (Some("branch.head"), Some(name)) => st.branch = Some(name.to_string()),
                (Some("branch.upstream"), Some(name)) => st.upstream = Some(name.to_string()),
                (Some("branch.ab"), Some(ab)) => {
                    for part in ab.split(' ') {
                        if let Some(n) = part.strip_prefix('+') {
                            st.ahead = n.parse().unwrap_or(0);
                        } else if let Some(n) = part.strip_prefix('-') {
                            st.behind = n.parse().unwrap_or(0);
                        }
                    }
                }
                _ => {}
            }
            continue;
        }
        let xy = |f: &[&str]| -> (char, char) {
            let mut c = f.get(1).unwrap_or(&"..").chars();
            (c.next().unwrap_or('.'), c.next().unwrap_or('.'))
        };
        match first {
            '1' => {
                let f: Vec<&str> = tok.splitn(9, ' ').collect();
                if f.len() == 9 {
                    let (x, y) = xy(&f);
                    push(&mut st, f[8], kind_from_xy(x, y), columns(x, y, None));
                }
            }
            '2' => {
                let f: Vec<&str> = tok.splitn(10, ' ').collect();
                let original = tokens.next();
                if f.len() == 10 {
                    let (x, y) = xy(&f);
                    push(&mut st, f[9], kind_from_xy(x, y), columns(x, y, original));
                }
            }
            'u' => {
                let f: Vec<&str> = tok.splitn(11, ' ').collect();
                if f.len() == 11 {
                    push(
                        &mut st,
                        f[10],
                        ChangeKind::Conflicted,
                        Columns::unstaged(ChangeKind::Conflicted),
                    );
                }
            }
            '?' => {
                if let Some(path) = tok.get(2..) {
                    push(
                        &mut st,
                        path,
                        ChangeKind::Untracked,
                        Columns::unstaged(ChangeKind::Untracked),
                    );
                }
            }
            _ => {}
        }
    }
    st.entries.sort_by(|a, b| a.path.cmp(&b.path));
    st
}

/// Which of `names`, entries of the folder `dir`, git ignores (a tracked file is
/// never ignored; everything inside an ignored folder is). Empty outside a repo, or
/// when git cannot say: an entry that is not marked is just shown as usual.
pub fn ignored_among(dir: &Path, names: &[String]) -> HashSet<String> {
    if names.is_empty() {
        return HashSet::new();
    }
    let Ok(mut command) = git_command(dir, &["check-ignore", "-z", "--stdin"]) else {
        return HashSet::new();
    };
    let Ok(mut child) = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    else {
        return HashSet::new();
    };
    // A thread feeds stdin, so a long list cannot fill the pipes both ways and stall.
    let mut input = Vec::new();
    for name in names {
        // check-ignore reads a leading `:` as pathspec magic and has no literal mode; `./` rules that out.
        input.extend_from_slice(b"./");
        input.extend_from_slice(name.as_bytes());
        input.push(0);
    }
    let writer = child.stdin.take().map(|mut stdin| {
        thread::spawn(move || {
            use std::io::Write;
            let _ = stdin.write_all(&input);
        })
    });
    let out = child.wait_with_output();
    if let Some(writer) = writer {
        let _ = writer.join();
    }
    // Exit 1 means none are ignored and 128 that this is no repo: both leave stdout empty.
    match out {
        Ok(out) => out
            .stdout
            .split(|b| *b == 0)
            .filter(|name| !name.is_empty())
            .map(|name| {
                String::from_utf8_lossy(name.strip_prefix(b"./").unwrap_or(name)).into_owned()
            })
            .collect(),
        Err(_) => HashSet::new(),
    }
}

/// Checks paths from the UI: relative to the opened folder, inside it, and
/// at least one. They are passed to git as literal pathspecs.
fn checked_paths(paths: &[String]) -> Result<Vec<&str>> {
    if paths.is_empty() {
        return Err(NgyError::InvalidInput("No files given".into()));
    }
    paths
        .iter()
        .map(|p| {
            let ok = !p.is_empty()
                && Path::new(p)
                    .components()
                    .all(|c| matches!(c, std::path::Component::Normal(_)));
            if ok {
                Ok(p.as_str())
            } else {
                Err(NgyError::OutsideRoot(format!(
                    "{p} is not a path inside the repo"
                )))
            }
        })
        .collect()
}

/// How long a git command that changes the repo may run, hooks included,
/// before it is stopped, so a hook that never ends cannot lock the view for good.
const WRITE_TIMEOUT: Duration = Duration::from_secs(300);

/// Runs a git command that changes the repo in `dir`, with `input` on its
/// stdin; its error text becomes the error.
fn git_write(dir: &Path, args: &[&str], input: Option<&[u8]>) -> Result<String> {
    if !dir.is_dir() {
        return Err(NgyError::NotFound(format!(
            "{} is not a folder",
            dir.display()
        )));
    }
    let mut child = Command::new("git")
        .arg("--literal-pathspecs")
        .args(["-c", "core.quotepath=false"])
        .args(args)
        .current_dir(dir)
        .env("LC_ALL", "C")
        .env("GIT_TERMINAL_PROMPT", "0")
        // Nothing may wait for an editor the user cannot see.
        .env("GIT_EDITOR", "true")
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => {
                NgyError::Git("git is not installed or not on PATH".into())
            }
            _ => NgyError::Git(e.to_string()),
        })?;
    // Threads feed stdin and drain the pipes, so a large input or output cannot
    // block git, and a process a hook leaves holding a pipe cannot block us.
    if let (Some(text), Some(mut stdin)) = (input, child.stdin.take()) {
        let text = text.to_vec();
        thread::spawn(move || {
            use std::io::Write;
            let _ = stdin.write_all(&text);
        });
    }
    let (done_tx, done_rx) = std::sync::mpsc::channel::<()>();
    let drain = |pipe: Option<Box<dyn std::io::Read + Send>>| {
        let buf = Arc::new(Mutex::new(Vec::new()));
        if let Some(mut pipe) = pipe {
            let (buf, done) = (buf.clone(), done_tx.clone());
            thread::spawn(move || {
                let mut chunk = [0u8; 8192];
                while let Ok(n @ 1..) = pipe.read(&mut chunk) {
                    buf.lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .extend_from_slice(&chunk[..n]);
                }
                let _ = done.send(());
            });
        }
        buf
    };
    let stdout = drain(child.stdout.take().map(|p| Box::new(p) as _));
    let stderr = drain(child.stderr.take().map(|p| Box::new(p) as _));
    let started = Instant::now();
    let status = loop {
        match child.try_wait().map_err(|e| NgyError::Git(e.to_string()))? {
            Some(status) => break status,
            None if started.elapsed() > WRITE_TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(NgyError::Git(format!(
                    "git {} took longer than {} minutes and was stopped",
                    args.first().unwrap_or(&""),
                    WRITE_TIMEOUT.as_secs() / 60
                )));
            }
            None => thread::sleep(Duration::from_millis(20)),
        }
    };
    // Let the readers take what is left in the pipes, unless something a hook
    // started still holds them open.
    drop(done_tx);
    let until = Instant::now() + Duration::from_secs(2);
    for _ in 0..2 {
        let left = until.saturating_duration_since(Instant::now());
        if done_rx.recv_timeout(left).is_err() {
            break;
        }
    }
    let text = |buf: &Arc<Mutex<Vec<u8>>>| {
        let buf = buf.lock().unwrap_or_else(|e| e.into_inner());
        String::from_utf8_lossy(&buf).trim().to_string()
    };
    let (out, err) = (text(&stdout), text(&stderr));
    if status.success() {
        Ok(out)
    } else if err.is_empty() {
        Err(NgyError::Git(out))
    } else {
        Err(NgyError::Git(err))
    }
}

/// Runs a git command on `paths`, given as literal pathspecs on stdin: no
/// length limit, and no name read as an option or a pattern.
fn git_write_paths(dir: &Path, args: &[&str], paths: &[String]) -> Result<()> {
    let mut input = Vec::new();
    for p in paths {
        input.extend_from_slice(p.as_bytes());
        input.push(0);
    }
    let mut args = args.to_vec();
    args.extend(["--pathspec-from-file=-", "--pathspec-file-nul"]);
    git_write(dir, &args, Some(&input)).map(drop)
}

fn has_head(root: &Path) -> Result<bool> {
    Ok(git(root, &["rev-parse", "--verify", "-q", "HEAD"])?
        .status
        .success())
}

/// The repo's top folder, and the whole repo's status with paths from there.
fn repo_status(root: &Path) -> Result<(PathBuf, GitStatus)> {
    let out = git(root, &["rev-parse", "--show-toplevel"])?;
    if !out.status.success() {
        return Err(NgyError::Git(stderr_of(&out)));
    }
    let top = PathBuf::from(String::from_utf8_lossy(&out.stdout).trim_end_matches('\n'));
    let out = git(
        &top,
        &["status", "--porcelain=v2", "-z", "--untracked-files=all"],
    )?;
    if !out.status.success() {
        return Err(NgyError::Git(stderr_of(&out)));
    }
    Ok((top, parse_status(&String::from_utf8_lossy(&out.stdout), "")))
}

/// The status entries for `paths` (relative to `root`) as they are now, with
/// paths from the repo's top folder. Paths with no change any more are left
/// out: the list on screen may be a few seconds old.
fn current_entries(root: &Path, paths: &[String]) -> Result<(PathBuf, Vec<GitEntry>)> {
    let paths = checked_paths(paths)?;
    let prefix = git(root, &["rev-parse", "--show-prefix"])?;
    if !prefix.status.success() {
        return Err(NgyError::Git(stderr_of(&prefix)));
    }
    let prefix = String::from_utf8_lossy(&prefix.stdout)
        .trim_end()
        .to_string();
    let wanted: std::collections::HashSet<String> =
        paths.iter().map(|p| format!("{prefix}{p}")).collect();
    let (top, status) = repo_status(root)?;
    let entries = status
        .entries
        .into_iter()
        .filter(|e| wanted.contains(&e.path))
        .collect();
    Ok((top, entries))
}

/// Stages `paths` (relative to `root`) as they are now: changes, new files
/// and deletions alike.
pub fn stage(root: &Path, paths: &[String]) -> Result<()> {
    let (top, entries) = current_entries(root, paths)?;
    let paths: Vec<String> = entries
        .into_iter()
        .filter(|e| e.worktree.is_some())
        .map(|e| e.path)
        .collect();
    if paths.is_empty() {
        return Ok(());
    }
    git_write_paths(&top, &["add", "-A"], &paths)
}

/// Takes `paths` out of the index again, keeping the files as they are. A
/// staged rename is unstaged with its old path, also outside the opened folder.
/// Before the first commit there is no `HEAD` to go back to, so they leave the index.
pub fn unstage(root: &Path, paths: &[String]) -> Result<()> {
    let (top, entries) = current_entries(root, paths)?;
    let paths: Vec<String> = entries
        .into_iter()
        .filter(|e| e.index.is_some())
        .flat_map(|e| std::iter::once(e.path).chain(e.original))
        .collect();
    if paths.is_empty() {
        return Ok(());
    }
    if has_head(root)? {
        git_write_paths(&top, &["restore", "--staged"], &paths)
    } else {
        // `-f`: also a file edited after it was staged. With `--cached` it only touches the index.
        git_write_paths(&top, &["rm", "--cached", "-f", "-r", "-q"], &paths)
    }
}

/// Commits what is staged with `message`, passed to git as is. Returns the
/// new commit's short hash. Hooks run; their output is the error when they fail.
pub fn commit(root: &Path, message: &str) -> Result<String> {
    if message.trim().is_empty() {
        return Err(NgyError::InvalidInput("The commit message is empty".into()));
    }
    git_write(root, &["commit", "-q", "-F", "-"], Some(message.as_bytes()))?;
    git_write(root, &["rev-parse", "--short", "HEAD"], None)
}

/// The content of `path` at `HEAD`, decoded with `encoding`. `None` when the
/// file is not in `HEAD` (new file, no commits yet, not a repo, or `path` is a folder).
pub fn head_file(root: &Path, path: &Path, encoding: Option<&str>) -> Result<Option<FileContent>> {
    let resolved = ngyfs::confine(root, path)?;
    let root_canon = ngyfs::canonical(root)?;
    let rel = resolved
        .strip_prefix(&root_canon)
        .ok()
        .filter(|rel| !rel.as_os_str().is_empty())
        .ok_or_else(|| NgyError::InvalidInput(format!("{} is not a file", path.display())))?;
    let rel = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/");

    // `ls-tree -l` says whether it is a file and how big, without reading the content.
    let listing = git(
        &root_canon,
        &["ls-tree", "-l", "HEAD", "--", &format!("./{rel}")],
    )?;
    if !listing.status.success() {
        return Ok(None);
    }
    let listing = String::from_utf8_lossy(&listing.stdout);
    let Some(meta) = listing.split('\t').next() else {
        return Ok(None);
    };
    let fields: Vec<&str> = meta.split_whitespace().collect();
    if fields.len() < 4 || fields[1] != "blob" {
        return Ok(None);
    }
    let size: u64 = fields[3].parse().unwrap_or(0);
    if size > encoding::MAX_TEXT_BYTES {
        return Ok(Some(FileContent::TooLarge {
            size,
            limit: encoding::MAX_TEXT_BYTES,
        }));
    }
    let out = git(&root_canon, &["show", &format!("HEAD:./{rel}")])?;
    if !out.status.success() {
        return Ok(None);
    }
    encoding::decode(&out.stdout, encoding).map(Some)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn parses_the_branch_list() {
        let raw = "*\x1fmain\x1forigin/main\x1f\x1f1700000300\x1fFix a thing\n\
 \x1ffeat/x\x1forigin/feat/x\x1f[ahead 2, behind 1]\x1f1700000200\x1fWork: in, progress\n\
 \x1fold\x1forigin/old\x1f[gone]\x1f1700000100\x1fOld\n\
 \x1flocal-only\x1f\x1f\x1f1700000000\x1f\n\
 \x1fbehind-only\x1forigin/b\x1f[behind 4]\x1f1699999999\x1fx\n";
        let got = parse_branches(raw);
        let summary: Vec<_> = got
            .iter()
            .map(|b| (b.name.as_str(), b.current, b.ahead, b.behind, b.gone))
            .collect();
        assert_eq!(
            summary,
            [
                ("main", true, 0, 0, false),
                ("feat/x", false, 2, 1, false),
                ("old", false, 0, 0, true),
                ("local-only", false, 0, 0, false),
                ("behind-only", false, 0, 4, false),
            ]
        );
        assert_eq!(got[0].upstream.as_deref(), Some("origin/main"));
        assert_eq!(got[3].upstream, None);
        assert_eq!(got[1].subject, "Work: in, progress");
        assert_eq!(got[1].committed, 1_700_000_200);
    }

    #[test]
    fn lists_real_branches_and_nothing_outside_a_repo() {
        let d = tempdir().unwrap();
        let r = d.path();
        assert!(branches(r).unwrap().is_empty(), "not a repo");
        let run = |args: &[&str]| {
            let out = Command::new("git")
                .args(["-c", "user.name=t", "-c", "user.email=t@t"])
                .args(args)
                .current_dir(r)
                .output()
                .unwrap();
            assert!(out.status.success(), "git {args:?}");
        };
        run(&["init", "-q", "-b", "main"]);
        fs::write(r.join("a"), "").unwrap();
        run(&["add", "a"]);
        run(&["commit", "-q", "-m", "first: commit"]);
        run(&["branch", "side"]);
        let got = branches(r).unwrap();
        let names: Vec<_> = got.iter().map(|b| (b.name.as_str(), b.current)).collect();
        assert_eq!(got.len(), 2);
        assert!(names.contains(&("main", true)));
        assert!(names.contains(&("side", false)));
        assert_eq!(got[0].subject, "first: commit");
        assert!(got[0].committed > 0);
    }

    #[test]
    fn parses_branch_and_entries() {
        let raw = "# branch.oid abc\0# branch.head main\0# branch.upstream origin/main\0# branch.ab +2 -1\0\
1 .M N... 100644 100644 100644 a b src/a b.rs\0\
1 A. N... 000000 100644 100644 0 b new.txt\0\
2 R. N... 100644 100644 100644 a b R100 renamed.txt\0old.txt\0\
u UU N... 100644 100644 100644 100644 a b c conflict.txt\0\
? notes/todo.md\0! ignored.log\0";
        let st = parse_status(raw, "");
        assert_eq!(st.branch.as_deref(), Some("main"));
        assert_eq!((st.ahead, st.behind), (2, 1));
        assert_eq!(st.upstream.as_deref(), Some("origin/main"));
        let got: Vec<_> = st
            .entries
            .iter()
            .map(|e| (e.path.as_str(), e.kind, e.staged))
            .collect();
        assert_eq!(
            got,
            [
                ("conflict.txt", ChangeKind::Conflicted, false),
                ("new.txt", ChangeKind::Added, true),
                ("notes/todo.md", ChangeKind::Untracked, false),
                ("renamed.txt", ChangeKind::Renamed, true),
                ("src/a b.rs", ChangeKind::Modified, false),
            ]
        );
    }

    #[test]
    fn splits_staged_and_unstaged_sides() {
        let raw = "1 MM N... 100644 100644 100644 a b both.txt\0\
1 .D N... 100644 100644 000000 a b gone.txt\0\
2 R. N... 100644 100644 100644 a b R100 sub/new.txt\0sub/old.txt\0\
1 AA N... 100644 100644 100644 a b clash.txt\0? fresh.txt\0";
        let st = parse_status(raw, "");
        let got: Vec<_> = st
            .entries
            .iter()
            .map(|e| (e.path.as_str(), e.index, e.worktree, e.original.as_deref()))
            .collect();
        use ChangeKind::*;
        assert_eq!(
            got,
            [
                ("both.txt", Some(Modified), Some(Modified), None),
                ("clash.txt", None, Some(Conflicted), None),
                ("fresh.txt", None, Some(Untracked), None),
                ("gone.txt", None, Some(Deleted), None),
                ("sub/new.txt", Some(Renamed), None, Some("sub/old.txt")),
            ]
        );
        // Inside a subfolder, the original path is relative to it too.
        let st = parse_status(raw, "sub/");
        assert_eq!(st.entries[0].original.as_deref(), Some("old.txt"));
    }

    #[test]
    fn stages_unstages_and_commits() {
        let d = tempdir().unwrap();
        let r = d.path();
        run(r, &["init", "-q", "-b", "main"]);
        run(r, &["config", "user.name", "t"]);
        run(r, &["config", "user.email", "t@t"]);
        run(r, &["config", "commit.gpgsign", "false"]);
        // Before the first commit, unstaging takes files out of the index.
        fs::write(r.join("a.txt"), "one\n").unwrap();
        fs::write(r.join("[x].txt"), "literal\n").unwrap();
        // A path with no change any more (the list was stale) is skipped, not an error.
        stage(r, &["a.txt".into(), "[x].txt".into(), "gone.txt".into()]).unwrap();
        // Edited after staging: git rm --cached alone would refuse.
        fs::write(r.join("[x].txt"), "edited\n").unwrap();
        unstage(r, &["[x].txt".into(), "gone.txt".into()]).unwrap();
        let st = status(r).unwrap();
        let sides: Vec<_> = st
            .entries
            .iter()
            .map(|e| (e.path.as_str(), e.index, e.worktree))
            .collect();
        assert_eq!(
            sides,
            [
                ("[x].txt", None, Some(ChangeKind::Untracked)),
                ("a.txt", Some(ChangeKind::Added), None),
            ]
        );

        let message = "Fix \"quotes\" and $HOME\n\nSecond paragraph; `ticks`\n";
        let hash = commit(r, message).unwrap();
        assert!(!hash.is_empty());
        let out = Command::new("git")
            .args(["log", "-1", "--format=%B"])
            .current_dir(r)
            .output()
            .unwrap();
        assert_eq!(
            String::from_utf8_lossy(&out.stdout).trim_end(),
            message.trim_end()
        );

        // After it, unstaging goes back to HEAD and keeps the file's new content.
        fs::write(r.join("a.txt"), "two\n").unwrap();
        fs::remove_file(r.join("[x].txt")).ok();
        stage(r, &["a.txt".into()]).unwrap();
        unstage(r, &["a.txt".into()]).unwrap();
        let st = status(r).unwrap();
        assert_eq!(st.entries[0].index, None);
        assert_eq!(st.entries[0].worktree, Some(ChangeKind::Modified));
        assert_eq!(fs::read_to_string(r.join("a.txt")).unwrap(), "two\n");

        // A deletion stages too.
        fs::remove_file(r.join("a.txt")).unwrap();
        stage(r, &["a.txt".into()]).unwrap();
        assert_eq!(
            status(r).unwrap().entries[0].index,
            Some(ChangeKind::Deleted)
        );
    }

    #[test]
    fn works_from_a_folder_inside_the_repo() {
        let d = tempdir().unwrap();
        let r = d.path();
        run(r, &["init", "-q", "-b", "main"]);
        run(r, &["config", "user.name", "t"]);
        run(r, &["config", "user.email", "t@t"]);
        run(r, &["config", "commit.gpgsign", "false"]);
        fs::create_dir(r.join("sub")).unwrap();
        fs::write(r.join("a.txt"), "a\n").unwrap();
        fs::write(r.join("README"), "r\n").unwrap();
        run(r, &["add", "-A"]);
        run(r, &["commit", "-q", "-m", "init"]);
        let sub = r.join("sub");

        // Staged from the repo's top: not listed in sub/, but counted.
        fs::write(r.join("README"), "changed\n").unwrap();
        run(r, &["add", "README"]);
        assert_eq!(status(&sub).unwrap().staged_elsewhere, 1);
        assert_eq!(status(r).unwrap().staged_elsewhere, 0);
        run(r, &["restore", "--staged", "README"]);

        // A rename into sub/ unstages whole, its old path outside sub/ included.
        run(r, &["mv", "a.txt", "sub/a2.txt"]);
        let st = status(&sub).unwrap();
        assert_eq!(st.entries[0].path, "a2.txt");
        assert_eq!(st.entries[0].original, None);
        unstage(&sub, &["a2.txt".into()]).unwrap();
        let whole = status(r).unwrap();
        assert!(whole.entries.iter().all(|e| e.index.is_none()), "{whole:?}");
        stage(&sub, &["a2.txt".into()]).unwrap();
        assert_eq!(
            status(&sub).unwrap().entries[0].index,
            Some(ChangeKind::Added)
        );
    }

    #[test]
    fn refuses_empty_commits_and_paths_outside() {
        let d = tempdir().unwrap();
        let r = d.path();
        run(r, &["init", "-q", "-b", "main"]);
        assert!(matches!(commit(r, "  \n"), Err(NgyError::InvalidInput(_))));
        // Nothing staged: git's own message comes back.
        assert!(matches!(commit(r, "msg"), Err(NgyError::Git(_))));
        for bad in ["../x", "/etc/passwd", "a/../../b", ""] {
            assert!(
                matches!(stage(r, &[bad.into()]), Err(NgyError::OutsideRoot(_))),
                "{bad:?}"
            );
        }
        assert!(matches!(stage(r, &[]), Err(NgyError::InvalidInput(_))));
    }

    #[test]
    fn detached_head_has_no_branch() {
        let st = parse_status("# branch.head (detached)\0", "");
        assert!(st.detached && st.branch.is_none());
    }

    #[test]
    fn prefix_scopes_and_strips_entries() {
        let raw = "1 .M N... 100644 100644 100644 a b sub/x.rs\x001 .M N... 100644 100644 100644 a b other/y.rs\0";
        let st = parse_status(raw, "sub/");
        assert_eq!(st.entries.len(), 1);
        assert_eq!(st.entries[0].path, "x.rs");
    }

    fn run(dir: &Path, args: &[&str]) {
        let ok = Command::new("git")
            .args([
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "-c",
                "commit.gpgsign=false",
            ])
            .args(args)
            .current_dir(dir)
            .status()
            .unwrap()
            .success();
        assert!(ok, "git {args:?} failed");
    }

    #[test]
    fn lists_worktrees_main_first() {
        let out = "worktree /a/main\nHEAD 1\nbranch refs/heads/develop\n\nworktree /a/wt one\nHEAD 2\ndetached\n\n";
        assert_eq!(
            parse_worktrees(out),
            vec![PathBuf::from("/a/main"), PathBuf::from("/a/wt one")]
        );

        let d = tempdir().unwrap();
        assert!(worktrees(d.path()).unwrap().is_empty());
        let repo = d.path().join("repo");
        fs::create_dir(&repo).unwrap();
        run(&repo, &["init", "-q", "-b", "main"]);
        run(&repo, &["commit", "-q", "--allow-empty", "-m", "init"]);
        run(&repo, &["worktree", "add", "-q", "../wt", "-b", "wt"]);
        let found: Vec<PathBuf> = worktrees(&repo)
            .unwrap()
            .iter()
            .map(|p| p.canonicalize().unwrap())
            .collect();
        assert_eq!(
            found,
            vec![
                repo.canonicalize().unwrap(),
                d.path().join("wt").canonicalize().unwrap()
            ]
        );
    }

    #[test]
    fn not_a_repo_is_reported_not_errored() {
        let d = tempdir().unwrap();
        let st = status(d.path()).unwrap();
        assert!(!st.is_repo);
    }

    #[test]
    fn real_repo_status_and_head_content() {
        let d = tempdir().unwrap();
        let r = d.path();
        run(r, &["init", "-q", "-b", "main"]);
        fs::write(r.join("a.txt"), "one\n").unwrap();
        run(r, &["add", "."]);
        run(r, &["commit", "-q", "-m", "init"]);
        fs::write(r.join("a.txt"), "two\n").unwrap();
        fs::write(r.join("new.txt"), "n").unwrap();

        let st = status(r).unwrap();
        assert!(st.is_repo);
        assert_eq!(st.branch.as_deref(), Some("main"));
        let got: Vec<_> = st
            .entries
            .iter()
            .map(|e| (e.path.as_str(), e.kind))
            .collect();
        assert_eq!(
            got,
            [
                ("a.txt", ChangeKind::Modified),
                ("new.txt", ChangeKind::Untracked)
            ]
        );

        let head = head_file(r, &r.join("a.txt"), None).unwrap().unwrap();
        match head {
            FileContent::Text(t) => assert_eq!(t.text, "one\n"),
            other => panic!("{other:?}"),
        }
        assert!(head_file(r, &r.join("new.txt"), None).unwrap().is_none());
    }

    #[test]
    fn head_file_covers_deleted_files_folders_and_big_blobs() {
        let d = tempdir().unwrap();
        let r = d.path();
        run(r, &["init", "-q", "-b", "main"]);
        fs::create_dir_all(r.join("src/old")).unwrap();
        fs::write(r.join("src/old/a.rs"), "fn a() {}\n").unwrap();
        fs::write(r.join("big.txt"), vec![b'x'; 11 * 1024 * 1024]).unwrap();
        run(r, &["add", "."]);
        run(r, &["commit", "-q", "-m", "init"]);

        // A file in a folder that no longer exists.
        fs::remove_dir_all(r.join("src")).unwrap();
        let deleted = head_file(r, &r.join("src/old/a.rs"), None)
            .unwrap()
            .unwrap();
        match deleted {
            FileContent::Text(t) => assert_eq!(t.text, "fn a() {}\n"),
            other => panic!("{other:?}"),
        }
        // A folder, and the root itself, are not files.
        assert!(head_file(r, &r.join("src"), None).unwrap().is_none());
        assert!(matches!(
            head_file(r, r, None),
            Err(NgyError::InvalidInput(_))
        ));
        // A blob over the limit is reported without being read.
        assert!(matches!(
            head_file(r, &r.join("big.txt"), None).unwrap(),
            Some(FileContent::TooLarge { .. })
        ));
    }

    #[test]
    fn a_missing_root_is_not_found_not_a_missing_git() {
        let err = status(Path::new("/definitely/not/here")).unwrap_err();
        assert!(matches!(err, NgyError::NotFound(_)), "{err:?}");
    }

    #[test]
    fn head_file_rejects_paths_outside_root() {
        let d = tempdir().unwrap();
        let root = d.path().join("repo");
        fs::create_dir(&root).unwrap();
        fs::write(d.path().join("x.txt"), "x").unwrap();
        assert!(matches!(
            head_file(&root, &d.path().join("x.txt"), None),
            Err(NgyError::OutsideRoot(_))
        ));
    }
}
