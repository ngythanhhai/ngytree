//! Open pull requests and issues of a repo's GitHub project, read through the `gh` CLI.
//!
//! `gh` already knows the repo from its remotes (SSH aliases included) and the user's sign-in, so
//! NgyTree holds no token. Lists are read-only and answered whole: when `gh` is missing, not signed
//! in, or the repo has no GitHub remote, the answer says so (`Listing::Unavailable`) instead of
//! failing, for the UI to explain.

use serde::{Deserialize, Serialize};
use std::ffi::{OsStr, OsString};
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

/// How many items each list asks for.
const LIMIT: &str = "30";
/// Without this `gh` lists the newest created first, and an old one that just got a comment would
/// be cut off by the limit.
const SORT_UPDATED: &str = "sort:updated-desc";
/// How long `gh` may take: it is a network call.
const TIMEOUT: Duration = Duration::from_secs(25);

/// A list as `gh` could give it.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Listing<T> {
    Ready { items: Vec<T> },
    Unavailable { reason: Reason, message: String },
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Reason {
    /// `gh` is not installed.
    NoGh,
    NotSignedIn,
    /// No remote that points at GitHub.
    NoRemote,
    /// Anything else: `message` has `gh`'s own words.
    Failed,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct PullRequest {
    pub number: u64,
    pub title: String,
    pub author: String,
    pub draft: bool,
    /// The branch the pull request is from.
    pub branch: String,
    /// `APPROVED`, `CHANGES_REQUESTED` or `REVIEW_REQUIRED`; none when nobody was asked.
    pub review: Option<String>,
    /// ISO 8601.
    pub updated_at: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Label {
    pub name: String,
    /// Hex without `#`.
    pub color: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Issue {
    pub number: u64,
    pub title: String,
    pub author: String,
    pub labels: Vec<Label>,
    pub updated_at: String,
    pub url: String,
}

#[derive(Deserialize)]
struct Person {
    #[serde(default)]
    login: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPull {
    number: u64,
    title: String,
    author: Option<Person>,
    #[serde(default)]
    is_draft: bool,
    #[serde(default)]
    head_ref_name: String,
    #[serde(default)]
    review_decision: String,
    #[serde(default)]
    updated_at: String,
    url: String,
}

#[derive(Deserialize)]
struct RawLabel {
    name: String,
    #[serde(default)]
    color: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawIssue {
    number: u64,
    title: String,
    author: Option<Person>,
    #[serde(default)]
    labels: Vec<RawLabel>,
    #[serde(default)]
    updated_at: String,
    url: String,
}

/// Open pull requests of the repo at `dir`, most recently updated first.
pub fn pull_requests(dir: &Path) -> Listing<PullRequest> {
    list(
        dir,
        &default_programs(),
        &[
            "pr",
            "list",
            "--state",
            "open",
            "--limit",
            LIMIT,
            "--search",
            SORT_UPDATED,
            "--json",
            "number,title,author,isDraft,headRefName,reviewDecision,updatedAt,url",
        ],
        TIMEOUT,
        parse_pull_requests,
    )
}

/// Open issues of the repo at `dir`, most recently updated first.
pub fn issues(dir: &Path) -> Listing<Issue> {
    list(
        dir,
        &default_programs(),
        &[
            "issue",
            "list",
            "--state",
            "open",
            "--limit",
            LIMIT,
            "--search",
            SORT_UPDATED,
            "--json",
            "number,title,author,labels,updatedAt,url",
        ],
        TIMEOUT,
        parse_issues,
    )
}

pub fn parse_pull_requests(json: &str) -> Result<Vec<PullRequest>, String> {
    let raw: Vec<RawPull> = serde_json::from_str(json).map_err(|e| e.to_string())?;
    Ok(raw
        .into_iter()
        .map(|p| PullRequest {
            number: p.number,
            title: p.title,
            author: p.author.map(|a| a.login).unwrap_or_default(),
            draft: p.is_draft,
            branch: p.head_ref_name,
            review: Some(p.review_decision).filter(|r| !r.is_empty()),
            updated_at: p.updated_at,
            url: p.url,
        })
        .collect())
}

pub fn parse_issues(json: &str) -> Result<Vec<Issue>, String> {
    let raw: Vec<RawIssue> = serde_json::from_str(json).map_err(|e| e.to_string())?;
    Ok(raw
        .into_iter()
        .map(|i| Issue {
            number: i.number,
            title: i.title,
            author: i.author.map(|a| a.login).unwrap_or_default(),
            labels: i
                .labels
                .into_iter()
                .map(|l| Label {
                    name: l.name,
                    color: l.color,
                })
                .collect(),
            updated_at: i.updated_at,
            url: i.url,
        })
        .collect())
}

/// Where `gh` may be: on `PATH`, and in the places package managers put it, since an app
/// started from Finder has no shell's `PATH`.
fn default_programs() -> Vec<OsString> {
    let mut programs: Vec<OsString> = vec![
        "gh".into(),
        "/opt/homebrew/bin/gh".into(),
        "/usr/local/bin/gh".into(),
        "/usr/bin/gh".into(),
        "/home/linuxbrew/.linuxbrew/bin/gh".into(),
    ];
    if let Some(home) = std::env::var_os("HOME") {
        programs.push(Path::new(&home).join(".local/bin/gh").into_os_string());
    }
    programs
}

/// What running `gh` came to.
enum Ran {
    Done {
        ok: bool,
        stdout: String,
        stderr: String,
    },
    /// None of `programs` exists.
    Missing,
    TimedOut,
    Failed(String),
}

/// Runs the first of `programs` that exists, in `dir`, giving it `timeout`.
fn run(programs: &[OsString], dir: &Path, args: &[&str], timeout: Duration) -> Ran {
    for program in programs {
        match run_one(program, dir, args, timeout) {
            Ran::Missing => continue,
            other => return other,
        }
    }
    Ran::Missing
}

fn run_one(program: &OsStr, dir: &Path, args: &[&str], timeout: Duration) -> Ran {
    let spawned = Command::new(program)
        .args(args)
        .current_dir(dir)
        // Nothing may ask a question the user cannot see, page its output, or colour it.
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .env("GH_PAGER", "cat")
        .env("NO_COLOR", "1")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn();
    let mut child = match spawned {
        Ok(child) => child,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ran::Missing,
        Err(e) => return Ran::Failed(e.to_string()),
    };
    // Drain both pipes on threads, so a long answer cannot fill one and stall `gh`.
    let drain = |pipe: Option<Box<dyn Read + Send>>| {
        let buf = Arc::new(Mutex::new(Vec::new()));
        let handle = pipe.map(|mut pipe| {
            let buf = buf.clone();
            thread::spawn(move || {
                let mut chunk = [0u8; 8192];
                while let Ok(n @ 1..) = pipe.read(&mut chunk) {
                    buf.lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .extend_from_slice(&chunk[..n]);
                }
            })
        });
        (buf, handle)
    };
    let (stdout, out_thread) = drain(child.stdout.take().map(|p| Box::new(p) as _));
    let (stderr, err_thread) = drain(child.stderr.take().map(|p| Box::new(p) as _));
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Ran::TimedOut;
            }
            Ok(None) => thread::sleep(Duration::from_millis(20)),
            Err(e) => return Ran::Failed(e.to_string()),
        }
    };
    for handle in [out_thread, err_thread].into_iter().flatten() {
        let _ = handle.join();
    }
    let text = |buf: &Arc<Mutex<Vec<u8>>>| {
        String::from_utf8_lossy(&buf.lock().unwrap_or_else(|e| e.into_inner())).into_owned()
    };
    Ran::Done {
        ok: status.success(),
        stdout: text(&stdout),
        stderr: text(&stderr),
    }
}

/// Why a failed `gh` run failed, from what it printed.
fn reason_of(stderr: &str) -> Reason {
    let text = stderr.to_lowercase();
    // The "no GitHub remote" message also tells the user to run `gh auth login`: check it first.
    if text.contains("known github host") || text.contains("no git remotes") {
        Reason::NoRemote
    } else if text.contains("gh auth login")
        || text.contains("not logged in")
        || text.contains("http 401")
    {
        Reason::NotSignedIn
    } else {
        Reason::Failed
    }
}

fn list<T>(
    dir: &Path,
    programs: &[OsString],
    args: &[&str],
    timeout: Duration,
    parse: fn(&str) -> Result<Vec<T>, String>,
) -> Listing<T> {
    let unavailable = |reason, message: &str| Listing::Unavailable {
        reason,
        message: message.to_string(),
    };
    if !dir.is_dir() {
        return unavailable(
            Reason::Failed,
            &format!("{} is not a folder", dir.display()),
        );
    }
    match run(programs, dir, args, timeout) {
        Ran::Missing => unavailable(Reason::NoGh, "The GitHub CLI (gh) is not installed"),
        Ran::TimedOut => unavailable(
            Reason::Failed,
            &format!("GitHub did not answer in {} seconds", timeout.as_secs()),
        ),
        Ran::Failed(message) => unavailable(Reason::Failed, &message),
        Ran::Done {
            ok: false, stderr, ..
        } => {
            let message = stderr.trim();
            unavailable(reason_of(message), message)
        }
        Ran::Done { stdout, .. } => match parse(&stdout) {
            Ok(items) => Listing::Ready { items },
            Err(e) => unavailable(Reason::Failed, &format!("Could not read gh's answer: {e}")),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn reads_pull_requests() {
        let json = r#"[{"author":{"login":"ann","is_bot":false},"headRefName":"feat/a","isDraft":true,
            "number":7,"reviewDecision":"","title":"Add a","updatedAt":"2026-01-02T03:04:05Z","url":"https://github.com/o/r/pull/7"},
            {"author":null,"headRefName":"fix","isDraft":false,"number":6,"reviewDecision":"APPROVED",
            "title":"Fix","updatedAt":"2026-01-01T00:00:00Z","url":"https://github.com/o/r/pull/6"}]"#;
        let got = parse_pull_requests(json).unwrap();
        assert_eq!(got.len(), 2);
        assert_eq!(
            (
                got[0].number,
                got[0].author.as_str(),
                got[0].draft,
                got[0].review.as_deref()
            ),
            (7, "ann", true, None)
        );
        assert_eq!(got[0].branch, "feat/a");
        assert_eq!(
            (got[1].author.as_str(), got[1].review.as_deref()),
            ("", Some("APPROVED"))
        );
        assert!(parse_pull_requests("[]").unwrap().is_empty());
        assert!(parse_pull_requests("nope").is_err());
    }

    #[test]
    fn reads_issues_with_their_labels() {
        let json = r#"[{"author":{"login":"bo"},"labels":[{"name":"bug","color":"d73a4a","id":"x"},{"name":"ui","color":"ffffff"}],
            "number":3,"title":"Crash","updatedAt":"2026-02-03T00:00:00Z","url":"https://github.com/o/r/issues/3"}]"#;
        let got = parse_issues(json).unwrap();
        assert_eq!(got[0].number, 3);
        assert_eq!(got[0].labels.len(), 2);
        assert_eq!(
            (
                got[0].labels[0].name.as_str(),
                got[0].labels[0].color.as_str()
            ),
            ("bug", "d73a4a")
        );
    }

    #[test]
    fn tells_why_gh_failed() {
        assert_eq!(
            reason_of(
                "none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login`"
            ),
            Reason::NoRemote
        );
        assert_eq!(reason_of("no git remotes found"), Reason::NoRemote);
        assert_eq!(
            reason_of("To get started with GitHub CLI, please run:  gh auth login"),
            Reason::NotSignedIn
        );
        assert_eq!(reason_of("HTTP 401: Bad credentials"), Reason::NotSignedIn);
        assert_eq!(reason_of("something else broke"), Reason::Failed);
    }

    #[test]
    fn says_so_when_gh_is_not_installed() {
        let d = tempdir().unwrap();
        let got = list(
            d.path(),
            &["/no/such/gh".into()],
            &["pr", "list"],
            Duration::from_secs(5),
            parse_issues,
        );
        assert!(matches!(
            got,
            Listing::Unavailable {
                reason: Reason::NoGh,
                ..
            }
        ));
        let nowhere = list(
            &d.path().join("missing"),
            &["gh".into()],
            &[],
            Duration::from_secs(5),
            parse_issues,
        );
        assert!(matches!(
            nowhere,
            Listing::Unavailable {
                reason: Reason::Failed,
                ..
            }
        ));
    }

    #[cfg(unix)]
    mod with_a_fake_gh {
        use super::*;
        use std::os::unix::fs::PermissionsExt;

        /// A `gh` that runs `body` as a shell script.
        fn fake(dir: &Path, body: &str) -> OsString {
            let path = dir.join("gh");
            std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
            path.into_os_string()
        }

        fn issues_with(body: &str, timeout: Duration) -> Listing<Issue> {
            let d = tempdir().unwrap();
            let gh = fake(d.path(), body);
            list(d.path(), &[gh], &["issue", "list"], timeout, parse_issues)
        }

        #[test]
        fn gives_what_gh_prints() {
            let got = issues_with(
                r#"echo '[{"number":1,"title":"T","author":{"login":"a"},"labels":[],"updatedAt":"x","url":"https://u"}]'"#,
                Duration::from_secs(10),
            );
            let Listing::Ready { items } = got else {
                panic!("{got:?}")
            };
            assert_eq!(items[0].title, "T");
        }

        #[test]
        fn explains_a_failure_from_gh_s_own_words() {
            let got = issues_with("echo 'gh auth login' >&2; exit 4", Duration::from_secs(10));
            assert!(
                matches!(
                    got,
                    Listing::Unavailable {
                        reason: Reason::NotSignedIn,
                        ..
                    }
                ),
                "{got:?}"
            );
        }

        #[test]
        fn stops_a_gh_that_does_not_answer() {
            let started = Instant::now();
            let got = issues_with("sleep 30", Duration::from_millis(300));
            assert!(
                matches!(
                    got,
                    Listing::Unavailable {
                        reason: Reason::Failed,
                        ..
                    }
                ),
                "{got:?}"
            );
            assert!(started.elapsed() < Duration::from_secs(10));
        }

        #[test]
        fn is_not_confused_by_output_that_is_not_json() {
            let got = issues_with("echo hello", Duration::from_secs(10));
            assert!(
                matches!(
                    got,
                    Listing::Unavailable {
                        reason: Reason::Failed,
                        ..
                    }
                ),
                "{got:?}"
            );
        }
    }
}
