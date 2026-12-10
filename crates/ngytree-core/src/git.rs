//! Read-only git queries, done by running the `git` CLI.

use crate::encoding::{self, FileContent};
use crate::fs as ngyfs;
use ngytree_shared::{NgyError, Result};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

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
}

fn git(dir: &Path, args: &[&str]) -> Result<Output> {
    // A missing folder also makes `Command` report NotFound, so check it first.
    if !dir.is_dir() {
        return Err(NgyError::NotFound(format!(
            "{} is not a folder",
            dir.display()
        )));
    }
    Command::new("git")
        .arg("--no-optional-locks")
        .args(["-c", "core.quotepath=false"])
        .args(args)
        .current_dir(dir)
        .env("LC_ALL", "C")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .output()
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => {
                NgyError::Git("git is not installed or not on PATH".into())
            }
            _ => NgyError::Git(e.to_string()),
        })
}

fn stderr_of(out: &Output) -> String {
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

/// Parses `git status --porcelain=v2 --branch -z`. `prefix` is the opened
/// folder's path inside the repo (`""` or `"sub/dir/"`); entries outside it are dropped.
pub fn parse_status(stdout: &str, prefix: &str) -> GitStatus {
    let mut st = GitStatus {
        is_repo: true,
        ..GitStatus::default()
    };
    let push = |st: &mut GitStatus, path: &str, kind: ChangeKind, staged: bool| {
        if let Some(rel) = path.strip_prefix(prefix) {
            st.entries.push(GitEntry {
                path: rel.to_string(),
                kind,
                staged,
            });
        }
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
                    push(&mut st, f[8], kind_from_xy(x, y), x != '.');
                }
            }
            '2' => {
                let f: Vec<&str> = tok.splitn(10, ' ').collect();
                let _original = tokens.next();
                if f.len() == 10 {
                    let (x, y) = xy(&f);
                    push(&mut st, f[9], kind_from_xy(x, y), x != '.');
                }
            }
            'u' => {
                let f: Vec<&str> = tok.splitn(11, ' ').collect();
                if f.len() == 11 {
                    push(&mut st, f[10], ChangeKind::Conflicted, false);
                }
            }
            '?' => {
                if let Some(path) = tok.get(2..) {
                    push(&mut st, path, ChangeKind::Untracked, false);
                }
            }
            _ => {}
        }
    }
    st.entries.sort_by(|a, b| a.path.cmp(&b.path));
    st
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
