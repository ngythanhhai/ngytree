//! Filesystem operations for the file explorer and editor.
//!
//! Every function takes the repo `root` and refuses to touch a path that
//! resolves outside it (after `..` and symlinks are resolved).

use crate::encoding::{self, FileContent, MAX_TEXT_BYTES};
use ngytree_shared::{NgyError, Result};
use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct DirEntryInfo {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_symlink: bool,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EntryKind {
    File,
    Dir,
}

fn canonical_root(root: &Path) -> Result<PathBuf> {
    fs::canonicalize(root).map_err(|e| NgyError::from_io(root, &e))
}

/// Resolves an existing `path` and checks it lies inside `root`.
fn resolve_existing(root: &Path, path: &Path) -> Result<PathBuf> {
    let root = canonical_root(root)?;
    let resolved = fs::canonicalize(path).map_err(|e| NgyError::from_io(path, &e))?;
    if resolved.starts_with(&root) {
        Ok(resolved)
    } else {
        Err(NgyError::OutsideRoot(format!(
            "{} is outside the repo",
            path.display()
        )))
    }
}

/// Lists a directory: folders first, then files, each sorted case-insensitively.
/// The `.git` folder is hidden.
pub fn list_dir(root: &Path, dir: &Path) -> Result<Vec<DirEntryInfo>> {
    let resolved = resolve_existing(root, dir)?;
    let mut entries = Vec::new();
    for item in fs::read_dir(&resolved).map_err(|e| NgyError::from_io(dir, &e))? {
        let item = item.map_err(|e| NgyError::from_io(dir, &e))?;
        let name = item.file_name().to_string_lossy().into_owned();
        if name == ".git" {
            continue;
        }
        let file_type = item.file_type().map_err(|e| NgyError::from_io(dir, &e))?;
        let is_symlink = file_type.is_symlink();
        // A symlink to a directory is shown as a directory.
        let is_dir = if is_symlink {
            item.path().is_dir()
        } else {
            file_type.is_dir()
        };
        entries.push(DirEntryInfo {
            path: dir.join(&name).to_string_lossy().into_owned(),
            name,
            is_dir,
            is_symlink,
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.name.cmp(&b.name))
    });
    Ok(entries)
}

/// Reads a file as text. `encoding` forces an encoding; `None` auto-detects.
pub fn read_file(root: &Path, path: &Path, encoding: Option<&str>) -> Result<FileContent> {
    let resolved = resolve_existing(root, path)?;
    let meta = fs::metadata(&resolved).map_err(|e| NgyError::from_io(path, &e))?;
    if !meta.is_file() {
        return Err(NgyError::InvalidInput(format!(
            "{} is not a file",
            path.display()
        )));
    }
    if meta.len() > MAX_TEXT_BYTES {
        return Ok(FileContent::TooLarge {
            size: meta.len(),
            limit: MAX_TEXT_BYTES,
        });
    }
    let bytes = fs::read(&resolved).map_err(|e| NgyError::from_io(path, &e))?;
    encoding::decode(&bytes, encoding)
}

/// Overwrites an existing file with `text` encoded as `encoding`.
pub fn write_file(root: &Path, path: &Path, text: &str, encoding: &str, bom: bool) -> Result<()> {
    let resolved = resolve_existing(root, path)?;
    if !resolved.is_file() {
        return Err(NgyError::InvalidInput(format!(
            "{} is not a file",
            path.display()
        )));
    }
    // Encode first so a failure leaves the file untouched.
    let bytes = encoding::encode(text, encoding, bom)?;
    write_atomic(&resolved, &bytes).map_err(|e| NgyError::from_io(path, &e))
}

fn validate_segments(name: &str) -> Result<Vec<&str>> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(NgyError::InvalidInput("Name cannot be empty".into()));
    }
    if trimmed.contains('\0') || trimmed.contains('\\') {
        return Err(NgyError::InvalidInput(format!("Invalid name: {trimmed}")));
    }
    let segments: Vec<&str> = trimmed.split('/').collect();
    for seg in &segments {
        if seg.is_empty() || *seg == "." || *seg == ".." || *seg == ".git" {
            return Err(NgyError::InvalidInput(format!("Invalid name: {trimmed}")));
        }
    }
    Ok(segments)
}

/// Creates a file or folder named `name` inside `parent`. `name` may contain
/// `/` to create intermediate folders, like VS Code. Never overwrites.
/// Returns the path of the new entry.
pub fn create_entry(root: &Path, parent: &Path, name: &str, kind: EntryKind) -> Result<String> {
    let segments = validate_segments(name)?;
    let root_canon = canonical_root(root)?;
    let mut current = resolve_existing(root, parent)?;
    if !current.is_dir() {
        return Err(NgyError::InvalidInput(format!(
            "{} is not a folder",
            parent.display()
        )));
    }
    let mut display = parent.to_path_buf();
    let last = segments.len() - 1;
    for (i, seg) in segments.iter().enumerate() {
        current.push(seg);
        display.push(seg);
        let is_last = i == last;
        match (is_last, kind) {
            (true, EntryKind::File) => {
                let mut f = fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(&current)
                    .map_err(|e| NgyError::from_io(&display, &e))?;
                f.flush().map_err(|e| NgyError::from_io(&display, &e))?;
            }
            (true, EntryKind::Dir) => {
                fs::create_dir(&current).map_err(|e| NgyError::from_io(&display, &e))?;
            }
            (false, _) => {
                if !current.exists() {
                    fs::create_dir(&current).map_err(|e| NgyError::from_io(&display, &e))?;
                }
                // An existing intermediate may be a symlink out of the repo.
                let real =
                    fs::canonicalize(&current).map_err(|e| NgyError::from_io(&display, &e))?;
                if !real.starts_with(&root_canon) {
                    return Err(NgyError::OutsideRoot(format!(
                        "{} is outside the repo",
                        display.display()
                    )));
                }
                if !real.is_dir() {
                    return Err(NgyError::InvalidInput(format!(
                        "{} is not a folder",
                        display.display()
                    )));
                }
                current = real;
            }
        }
    }
    Ok(display.to_string_lossy().into_owned())
}

/// Like `resolve_existing`, but the path may not exist (for example a file, or a
/// whole folder, deleted in the working tree). The nearest existing ancestor must
/// be inside `root`, and the missing part must be plain names.
pub fn confine(root: &Path, path: &Path) -> Result<PathBuf> {
    let mut missing: Vec<OsString> = Vec::new();
    let mut existing = path.to_path_buf();
    while !existing.exists() {
        let Some(name) = existing.file_name() else {
            return Err(NgyError::InvalidInput(format!(
                "Invalid path: {}",
                path.display()
            )));
        };
        missing.push(name.to_owned());
        existing = match existing.parent() {
            Some(parent) if !parent.as_os_str().is_empty() => parent.to_path_buf(),
            _ => return Err(NgyError::NotFound(format!("{} not found", path.display()))),
        };
    }
    let mut resolved = resolve_existing(root, &existing)?;
    for name in missing.iter().rev() {
        resolved.push(name);
    }
    Ok(resolved)
}

/// The canonical form of `root`, for callers that compare against `confine` results.
pub fn canonical(root: &Path) -> Result<PathBuf> {
    canonical_root(root)
}

/// Replaces `target` without ever leaving it truncated: the bytes go to a sibling
/// file first, which then takes the original's place.
fn write_atomic(target: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let (Some(dir), Some(name)) = (target.parent(), target.file_name()) else {
        return Err(std::io::Error::other("path has no parent folder"));
    };
    let tmp = dir.join(format!(
        ".{}.ngytree-{}.tmp",
        name.to_string_lossy(),
        std::process::id()
    ));
    let written = (|| {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        if let Ok(meta) = fs::metadata(target) {
            let _ = fs::set_permissions(&tmp, meta.permissions());
        }
        fs::rename(&tmp, target)
    })();
    match written {
        Ok(()) => Ok(()),
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            // The folder may be read-only while the file itself is writable.
            if e.kind() == std::io::ErrorKind::PermissionDenied {
                return fs::write(target, bytes);
            }
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn text(c: FileContent) -> String {
        match c {
            FileContent::Text(t) => t.text,
            other => panic!("expected text, got {other:?}"),
        }
    }

    #[test]
    fn lists_folders_first_sorted_and_hides_git() {
        let d = tempdir().unwrap();
        let r = d.path();
        fs::create_dir(r.join(".git")).unwrap();
        fs::create_dir(r.join("src")).unwrap();
        fs::create_dir(r.join("Assets")).unwrap();
        fs::write(r.join("b.txt"), "").unwrap();
        fs::write(r.join("A.txt"), "").unwrap();
        let names: Vec<_> = list_dir(r, r)
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(names, ["Assets", "src", "A.txt", "b.txt"]);
    }

    #[test]
    fn rejects_paths_outside_the_root() {
        let d = tempdir().unwrap();
        let root = d.path().join("repo");
        fs::create_dir(&root).unwrap();
        fs::write(d.path().join("secret.txt"), "x").unwrap();
        let sneaky = root.join("..").join("secret.txt");
        assert!(matches!(
            read_file(&root, &sneaky, None),
            Err(NgyError::OutsideRoot(_))
        ));
        assert!(matches!(
            list_dir(&root, d.path()),
            Err(NgyError::OutsideRoot(_))
        ));
        assert!(matches!(
            create_entry(&root, d.path(), "x.txt", EntryKind::File),
            Err(NgyError::OutsideRoot(_))
        ));
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_that_escape_the_root() {
        let d = tempdir().unwrap();
        let root = d.path().join("repo");
        let outside = d.path().join("outside");
        fs::create_dir(&root).unwrap();
        fs::create_dir(&outside).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("link")).unwrap();
        assert!(matches!(
            create_entry(&root, &root, "link/pwn.txt", EntryKind::File),
            Err(NgyError::OutsideRoot(_))
        ));
        assert!(!outside.join("pwn.txt").exists());
    }

    #[test]
    fn creates_nested_files_and_folders_without_overwriting() {
        let d = tempdir().unwrap();
        let r = d.path();
        let p = create_entry(r, r, "a/b/c.txt", EntryKind::File).unwrap();
        assert!(Path::new(&p).is_file());
        assert!(matches!(
            create_entry(r, r, "a/b/c.txt", EntryKind::File),
            Err(NgyError::AlreadyExists(_))
        ));
        create_entry(r, &r.join("a"), "docs", EntryKind::Dir).unwrap();
        assert!(r.join("a/docs").is_dir());
    }

    #[test]
    fn rejects_bad_names() {
        let d = tempdir().unwrap();
        let r = d.path();
        for bad in ["", "  ", "..", "a/../b", "/abs", "a//b", "x\\y", ".git"] {
            assert!(
                matches!(
                    create_entry(r, r, bad, EntryKind::File),
                    Err(NgyError::InvalidInput(_))
                ),
                "{bad:?}"
            );
        }
    }

    #[test]
    fn write_then_read_keeps_encoding_and_line_endings() {
        let d = tempdir().unwrap();
        let r = d.path();
        let f = r.join("jp.txt");
        fs::write(&f, "").unwrap();
        write_file(r, &f, "行1\r\n行2\r\n", "Shift_JIS", false).unwrap();
        assert_eq!(
            text(read_file(r, &f, Some("Shift_JIS")).unwrap()),
            "行1\r\n行2\r\n"
        );
    }

    #[test]
    fn failed_encode_leaves_file_untouched() {
        let d = tempdir().unwrap();
        let r = d.path();
        let f = r.join("a.txt");
        fs::write(&f, "keep").unwrap();
        assert!(write_file(r, &f, "😀", "Shift_JIS", false).is_err());
        assert_eq!(fs::read_to_string(&f).unwrap(), "keep");
    }

    #[test]
    fn write_replaces_the_file_in_place_and_leaves_no_temp_files() {
        let d = tempdir().unwrap();
        let r = d.path();
        let f = r.join("a.txt");
        fs::write(&f, "old").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&f, fs::Permissions::from_mode(0o640)).unwrap();
        }
        write_file(r, &f, "new content", "UTF-8", false).unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "new content");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(&f).unwrap().permissions().mode() & 0o777,
                0o640
            );
        }
        let names: Vec<_> = fs::read_dir(r)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, ["a.txt"]);
    }

    #[test]
    fn confine_accepts_missing_files_and_folders_inside_the_root() {
        let d = tempdir().unwrap();
        let r = d.path();
        let canon = fs::canonicalize(r).unwrap();
        assert_eq!(
            confine(r, &r.join("gone.txt")).unwrap(),
            canon.join("gone.txt")
        );
        assert_eq!(
            confine(r, &r.join("gone/dir/a.txt")).unwrap(),
            canon.join("gone/dir/a.txt")
        );
    }

    #[test]
    fn confine_rejects_missing_paths_that_climb_out_of_the_root() {
        let d = tempdir().unwrap();
        let root = d.path().join("repo");
        fs::create_dir(&root).unwrap();
        assert!(matches!(
            confine(&root, &root.join("gone/../../x.txt")),
            Err(NgyError::InvalidInput(_) | NgyError::OutsideRoot(_))
        ));
        assert!(matches!(
            confine(&root, &d.path().join("elsewhere/x.txt")),
            Err(NgyError::OutsideRoot(_))
        ));
    }

    #[test]
    fn write_requires_an_existing_file() {
        let d = tempdir().unwrap();
        let r = d.path();
        assert!(matches!(
            write_file(r, &r.join("nope.txt"), "x", "UTF-8", false),
            Err(NgyError::NotFound(_))
        ));
    }
}
