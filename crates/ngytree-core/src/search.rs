//! Finding text and files in a repo folder: "Find in files" and "Go to file".
//!
//! Text search is `git grep`, which skips what `.gitignore` hides, binary files and
//! `.git`, and includes untracked files. Outside a git repository it is not offered;
//! listing files falls back to a walk of the folder.

use crate::git::{git, stderr_of};
use ngytree_shared::{NgyError, Result};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

/// Most matches a search returns; `truncated` says there were more.
pub const MAX_MATCHES: usize = 1000;
/// Longest line text sent back, in characters. A longer line is cut around its first match.
const MAX_LINE_CHARS: usize = 240;
/// Most files "Go to file" lists.
pub const MAX_FILES: usize = 100_000;
/// Folders the fallback walk never enters.
const SKIPPED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "build",
    ".next",
    ".venv",
];

#[derive(Debug, Clone, Copy, Default, Deserialize)]
pub struct SearchOptions {
    pub case_sensitive: bool,
    pub whole_word: bool,
    /// The query is an extended regular expression, not plain text.
    pub regex: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct SearchMatch {
    /// Relative to the searched folder, with `/` separators.
    pub path: String,
    pub line: u32,
    /// Of the first match on the line, 1-based, in characters.
    pub column: u32,
    /// The line, without its line ending; cut around the match when very long.
    pub text: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq, Default)]
pub struct SearchResult {
    pub matches: Vec<SearchMatch>,
    pub truncated: bool,
}

/// Cuts `line` to about `MAX_LINE_CHARS` characters, keeping the match at `column` (1-based) in view.
fn window(line: &str, column: usize) -> String {
    let chars: Vec<char> = line.chars().collect();
    if chars.len() <= MAX_LINE_CHARS {
        return line.to_string();
    }
    let start = column
        .saturating_sub(1)
        .saturating_sub(40)
        .min(chars.len() - MAX_LINE_CHARS);
    let mut out: String = chars[start..start + MAX_LINE_CHARS].iter().collect();
    if start > 0 {
        out.insert(0, '…');
    }
    if start + MAX_LINE_CHARS < chars.len() {
        out.push('…');
    }
    out
}

/// Parses `git grep -z -n --column` output: `path NUL line NUL column NUL text` per line.
fn parse_grep(stdout: &[u8]) -> SearchResult {
    let mut result = SearchResult::default();
    for record in stdout.split(|&b| b == b'\n') {
        if record.is_empty() {
            continue;
        }
        let mut parts = record.splitn(4, |&b| b == 0);
        let (Some(path), Some(line), Some(column), Some(text)) =
            (parts.next(), parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        let num = |b: &[u8]| String::from_utf8_lossy(b).parse::<u32>().ok();
        let (Some(line), Some(byte_column)) = (num(line), num(column)) else {
            continue;
        };
        if result.matches.len() >= MAX_MATCHES {
            result.truncated = true;
            break;
        }
        let text = String::from_utf8_lossy(text);
        let text = text.trim_end_matches('\r');
        // git counts the column in bytes of the line.
        let column = text
            .get(..(byte_column as usize).saturating_sub(1))
            .or_else(|| {
                let mut end = (byte_column as usize).saturating_sub(1).min(text.len());
                while !text.is_char_boundary(end) {
                    end -= 1;
                }
                text.get(..end)
            })
            .map_or(1, |prefix| prefix.chars().count() + 1);
        result.matches.push(SearchMatch {
            path: String::from_utf8_lossy(path).into_owned(),
            line,
            column: column as u32,
            text: window(text, column),
        });
    }
    result
}

/// Finds `query` in the files of the git repository that holds `root` (limited to `root`).
pub fn search_text(root: &Path, query: &str, options: SearchOptions) -> Result<SearchResult> {
    if query.is_empty() {
        return Ok(SearchResult::default());
    }
    let mut args = vec!["grep", "-z", "-n", "--column", "-I", "--untracked"];
    args.push(if options.regex { "-E" } else { "-F" });
    if !options.case_sensitive {
        args.push("-i");
    }
    if options.whole_word {
        args.push("-w");
    }
    args.extend(["-e", query, "--", "."]);
    let out = git(root, &args)?;
    match out.status.code() {
        Some(0) => Ok(parse_grep(&out.stdout)),
        // No match.
        Some(1) => Ok(SearchResult::default()),
        _ => {
            let err = stderr_of(&out);
            if err.contains("not a git repository") {
                Err(NgyError::Unsupported(
                    "Search needs a git repository".into(),
                ))
            } else if options.regex {
                Err(NgyError::InvalidInput(format!(
                    "Invalid regular expression: {err}"
                )))
            } else {
                Err(NgyError::Git(err))
            }
        }
    }
}

fn walk(dir: &Path, base: &Path, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if out.len() >= MAX_FILES {
            return;
        }
        let name = entry.file_name();
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        if kind.is_dir() {
            if !SKIPPED_DIRS.iter().any(|d| name == *d) {
                walk(&path, base, out);
            }
        } else if kind.is_file()
            && let Ok(rel) = path.strip_prefix(base)
        {
            out.push(rel.to_string_lossy().replace('\\', "/"));
        }
    }
}

/// Every file under `root` that a "Go to file" box can offer, relative to it: the files of the
/// git repository without those `.gitignore` hides, or, outside one, a walk of the folder.
pub fn list_files(root: &Path) -> Result<Vec<String>> {
    let out = git(
        root,
        &[
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
        ],
    )?;
    let mut files: Vec<String> = if out.status.success() {
        out.stdout
            .split(|&b| b == 0)
            .filter(|p| !p.is_empty())
            .map(|p| String::from_utf8_lossy(p).into_owned())
            // A tracked file deleted from disk is still in the index.
            .filter(|p| root.join(p).is_file())
            .take(MAX_FILES)
            .collect()
    } else {
        let mut files = Vec::new();
        walk(root, root, &mut files);
        files
    };
    files.sort();
    files.dedup();
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;
    use tempfile::tempdir;

    fn run(dir: &Path, args: &[&str]) {
        let ok = Command::new("git")
            .args(["-c", "user.email=t@t", "-c", "user.name=t"])
            .args(args)
            .current_dir(dir)
            .status()
            .unwrap()
            .success();
        assert!(ok, "git {args:?}");
    }

    fn repo() -> tempfile::TempDir {
        let d = tempdir().unwrap();
        let r = d.path();
        run(r, &["init", "-q", "-b", "main"]);
        fs::create_dir_all(r.join("src")).unwrap();
        fs::write(r.join(".gitignore"), "ignored.txt\n").unwrap();
        fs::write(
            r.join("src/a.ts"),
            "const Alpha = 1;\nlet beta = alpha + 2;\r\n",
        )
        .unwrap();
        fs::write(r.join("b.txt"), "héllo wörld alpha\n").unwrap();
        fs::write(r.join("bin.dat"), b"alpha\0\x01").unwrap();
        run(r, &["add", "."]);
        run(r, &["commit", "-q", "-m", "init"]);
        fs::write(r.join("untracked.txt"), "alpha again\n").unwrap();
        fs::write(r.join("ignored.txt"), "alpha hidden\n").unwrap();
        d
    }

    fn paths(r: &SearchResult) -> Vec<(&str, u32)> {
        r.matches
            .iter()
            .map(|m| (m.path.as_str(), m.line))
            .collect()
    }

    #[test]
    fn finds_plain_text_ignoring_case_in_tracked_and_untracked_files_only() {
        let d = repo();
        let r = search_text(d.path(), "alpha", SearchOptions::default()).unwrap();
        assert_eq!(
            paths(&r),
            [
                ("b.txt", 1),
                ("src/a.ts", 1),
                ("src/a.ts", 2),
                ("untracked.txt", 1)
            ]
        );
        assert!(!r.truncated);
        // Not the ignored file, not the binary one.
        assert!(
            r.matches
                .iter()
                .all(|m| m.path != "ignored.txt" && m.path != "bin.dat")
        );
    }

    #[test]
    fn honours_case_whole_word_and_regex() {
        let d = repo();
        let case = SearchOptions {
            case_sensitive: true,
            ..Default::default()
        };
        assert_eq!(
            paths(&search_text(d.path(), "Alpha", case).unwrap()),
            [("src/a.ts", 1)]
        );
        let word = SearchOptions {
            whole_word: true,
            ..Default::default()
        };
        assert_eq!(
            search_text(d.path(), "alph", word).unwrap().matches.len(),
            0
        );
        let regex = SearchOptions {
            regex: true,
            ..Default::default()
        };
        assert_eq!(
            paths(&search_text(d.path(), "be.a = al", regex).unwrap()),
            [("src/a.ts", 2)]
        );
        // Plain text takes a regex's characters literally.
        assert!(
            search_text(d.path(), "be.a", SearchOptions::default())
                .unwrap()
                .matches
                .is_empty()
        );
        assert!(matches!(
            search_text(d.path(), "(", regex),
            Err(NgyError::InvalidInput(_))
        ));
        assert!(search_text(d.path(), "", regex).unwrap().matches.is_empty());
    }

    #[test]
    fn reports_columns_in_characters_and_strips_line_endings() {
        let d = repo();
        let r = search_text(d.path(), "wörld", SearchOptions::default()).unwrap();
        assert_eq!(r.matches[0].text, "héllo wörld alpha");
        // "héllo " is 6 characters but 7 bytes.
        assert_eq!(r.matches[0].column, 7);
        let r = search_text(d.path(), "+ 2", SearchOptions::default()).unwrap();
        assert_eq!(r.matches[0].text, "let beta = alpha + 2;");
    }

    #[test]
    fn a_dash_query_is_text_not_an_option_and_a_folder_outside_git_is_refused() {
        let d = repo();
        fs::write(d.path().join("dash.txt"), "run --force now\n").unwrap();
        let r = search_text(d.path(), "--force", SearchOptions::default()).unwrap();
        assert_eq!(paths(&r), [("dash.txt", 1)]);

        let plain = tempdir().unwrap();
        assert!(matches!(
            search_text(plain.path(), "x", SearchOptions::default()),
            Err(NgyError::Unsupported(_))
        ));
    }

    #[test]
    fn cuts_a_very_long_line_around_the_match() {
        let d = tempdir().unwrap();
        run(d.path(), &["init", "-q"]);
        let line = format!("{}needle{}", "a".repeat(500), "b".repeat(500));
        fs::write(d.path().join("long.txt"), &line).unwrap();
        let r = search_text(d.path(), "needle", SearchOptions::default()).unwrap();
        let m = &r.matches[0];
        assert_eq!(m.column, 501);
        assert!(m.text.chars().count() <= MAX_LINE_CHARS + 2);
        assert!(m.text.contains("needle") && m.text.starts_with('…') && m.text.ends_with('…'));
    }

    #[test]
    fn lists_files_without_ignored_or_deleted_ones() {
        let d = repo();
        fs::remove_file(d.path().join("b.txt")).unwrap();
        let files = list_files(d.path()).unwrap();
        assert_eq!(
            files,
            [".gitignore", "bin.dat", "src/a.ts", "untracked.txt"]
        );
    }

    #[test]
    fn lists_files_of_a_plain_folder_skipping_heavy_ones() {
        let d = tempdir().unwrap();
        let r = d.path();
        fs::create_dir_all(r.join("node_modules/x")).unwrap();
        fs::create_dir_all(r.join("docs")).unwrap();
        fs::write(r.join("node_modules/x/i.js"), "x").unwrap();
        fs::write(r.join("docs/a.md"), "x").unwrap();
        fs::write(r.join("b.md"), "x").unwrap();
        assert_eq!(list_files(r).unwrap(), ["b.md", "docs/a.md"]);
    }
}
