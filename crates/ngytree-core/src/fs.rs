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
use std::sync::atomic::{AtomicU64, Ordering};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct DirEntryInfo {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_symlink: bool,
    /// Git ignores it (a tracked file never is, and what is inside an ignored folder is).
    /// Not asked for system files, which are faded anyway: false for them.
    pub ignored: bool,
    /// Metadata the system keeps in the folder (`.DS_Store`, `Thumbs.db`), not the user's.
    pub system: bool,
}

/// Names of files the operating system writes into folders on its own.
const SYSTEM_FILES: [&str; 9] = [
    ".DS_Store",
    ".AppleDouble",
    ".Spotlight-V100",
    ".Trashes",
    ".fseventsd",
    ".TemporaryItems",
    "Thumbs.db",
    "desktop.ini",
    "$RECYCLE.BIN",
];

fn is_system_file(name: &str) -> bool {
    // `._name` is the AppleDouble companion macOS leaves on volumes that lack extended attributes.
    name.starts_with("._") || SYSTEM_FILES.iter().any(|s| s.eq_ignore_ascii_case(name))
}

/// Size and modification time of a file. Two equal stamps mean the file is
/// very likely unchanged, without reading it.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub struct FileStamp {
    pub size: u64,
    /// Milliseconds since the Unix epoch.
    pub modified: u64,
}

fn stamp_of(meta: &fs::Metadata) -> FileStamp {
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX));
    FileStamp {
        size: meta.len(),
        modified,
    }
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
pub(crate) fn resolve_existing(root: &Path, path: &Path) -> Result<PathBuf> {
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
        let system = is_system_file(&name);
        entries.push(DirEntryInfo {
            path: dir.join(&name).to_string_lossy().into_owned(),
            name,
            is_dir,
            is_symlink,
            ignored: false,
            system,
        });
    }
    // One git call for the whole folder. System files are dimmed anyway, so they are not asked about.
    let asked: Vec<String> = entries
        .iter()
        .filter(|e| !e.system)
        .map(|e| e.name.clone())
        .collect();
    let ignored = crate::git::ignored_among(&resolved, &asked);
    for entry in &mut entries {
        entry.ignored = ignored.contains(&entry.name);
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
    let mut content = encoding::decode(&bytes, encoding)?;
    if let FileContent::Text(text) = &mut content {
        text.modified = Some(stamp_of(&meta).modified);
    }
    Ok(content)
}

/// The stamp of a file, or `None` when it does not exist (any more).
pub fn stamp(root: &Path, path: &Path) -> Result<Option<FileStamp>> {
    let resolved = match resolve_existing(root, path) {
        Ok(p) => p,
        Err(NgyError::NotFound(_)) => return Ok(None),
        Err(e) => return Err(e),
    };
    let meta = fs::metadata(&resolved).map_err(|e| NgyError::from_io(path, &e))?;
    Ok(meta.is_file().then(|| stamp_of(&meta)))
}

/// Overwrites an existing file with `text` encoded as `encoding`, and returns
/// its new stamp. With `expected`, refuses with [`NgyError::Conflict`] when the
/// file no longer has that stamp: someone else changed it since it was read.
pub fn write_file(
    root: &Path,
    path: &Path,
    text: &str,
    encoding: &str,
    bom: bool,
    expected: Option<FileStamp>,
) -> Result<FileStamp> {
    let resolved = resolve_existing(root, path)?;
    let meta = fs::metadata(&resolved).map_err(|e| NgyError::from_io(path, &e))?;
    if !meta.is_file() {
        return Err(NgyError::InvalidInput(format!(
            "{} is not a file",
            path.display()
        )));
    }
    if expected.is_some_and(|want| want != stamp_of(&meta)) {
        return Err(NgyError::Conflict(format!(
            "{} changed on disk since it was opened",
            path.display()
        )));
    }
    // Encode first so a failure leaves the file untouched.
    let bytes = encoding::encode(text, encoding, bom)?;
    write_atomic(&resolved, &bytes).map_err(|e| NgyError::from_io(path, &e))?;
    let meta = fs::metadata(&resolved).map_err(|e| NgyError::from_io(path, &e))?;
    Ok(stamp_of(&meta))
}

/// `.git` in any case: macOS disks usually ignore case.
fn is_git_dir(name: impl AsRef<std::ffi::OsStr>) -> bool {
    name.as_ref().eq_ignore_ascii_case(".git")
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
        if seg.is_empty() || *seg == "." || *seg == ".." || is_git_dir(seg) {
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

/// An existing entry inside `root` that may be renamed or deleted: not the
/// root itself, and inside the repo through its parent folder. A symlink is the
/// link itself, never what it points at. Returns the entry's real path.
fn movable_entry(root: &Path, path: &Path) -> Result<PathBuf> {
    let name = path
        .file_name()
        .ok_or_else(|| NgyError::InvalidInput(format!("{} has no name", path.display())))?;
    let parent = path
        .parent()
        .ok_or_else(|| NgyError::InvalidInput(format!("{} has no folder", path.display())))?;
    let parent = resolve_existing(root, parent)?;
    let real = parent.join(name);
    fs::symlink_metadata(&real).map_err(|e| NgyError::from_io(path, &e))?;
    let root = canonical_root(root)?;
    if real == root {
        return Err(NgyError::InvalidInput(
            "The repo folder itself cannot be changed here".into(),
        ));
    }
    let inside_git = real
        .strip_prefix(&root)
        .is_ok_and(|rel| rel.components().any(|c| is_git_dir(c.as_os_str())));
    if inside_git {
        return Err(NgyError::InvalidInput(
            "The .git folder cannot be changed here".into(),
        ));
    }
    Ok(real)
}

/// Renames a file or folder within its folder. `new_name` is a single name, no
/// `/`. Never overwrites; changing only the case of the name is allowed.
/// Returns the new path.
pub fn rename_entry(root: &Path, path: &Path, new_name: &str) -> Result<String> {
    let segments = validate_segments(new_name)?;
    let [new_name] = segments.as_slice() else {
        return Err(NgyError::InvalidInput(format!(
            "A new name cannot contain /: {}",
            new_name.trim()
        )));
    };
    let from = movable_entry(root, path)?;
    let to = from.with_file_name(new_name);
    let display = path.with_file_name(new_name);
    if to == from {
        return Ok(display.to_string_lossy().into_owned());
    }
    let exists = || NgyError::AlreadyExists(format!("{} already exists", display.display()));
    // On a case-insensitive disk `a.txt` -> `A.txt` finds the file itself, which is
    // fine. A hard link to it under another name is not: renaming would do nothing.
    let case_only = from
        .file_name()
        .is_some_and(|old| old.to_string_lossy().to_lowercase() == new_name.to_lowercase());
    if let Ok(existing) = fs::symlink_metadata(&to) {
        let same = fs::symlink_metadata(&from).is_ok_and(|m| same_file(&m, &existing));
        if !(same && case_only) {
            return Err(exists());
        }
        fs::rename(&from, &to).map_err(|e| NgyError::from_io(path, &e))?;
    } else {
        rename_no_replace(&from, &to).map_err(|e| match e.kind() {
            std::io::ErrorKind::AlreadyExists => exists(),
            _ => NgyError::from_io(path, &e),
        })?;
    }
    Ok(display.to_string_lossy().into_owned())
}

/// An existing folder inside `root` that entries may be moved or copied into: not
/// `.git`, nor anything inside it. Returns its real path.
fn destination_folder(root: &Path, dest_dir: &Path) -> Result<PathBuf> {
    let dest = resolve_existing(root, dest_dir)?;
    if !fs::metadata(&dest).is_ok_and(|m| m.is_dir()) {
        return Err(NgyError::InvalidInput(format!(
            "{} is not a folder",
            dest_dir.display()
        )));
    }
    let root_canon = canonical_root(root)?;
    let into_git = dest
        .strip_prefix(&root_canon)
        .is_ok_and(|rel| rel.components().any(|c| is_git_dir(c.as_os_str())));
    if into_git {
        return Err(NgyError::InvalidInput(
            "Nothing can be put into the .git folder".into(),
        ));
    }
    Ok(dest)
}

/// Moves a file or folder into the folder `dest_dir`, keeping its name. Never
/// overwrites, and a folder cannot go into itself. Moving into the folder it is
/// already in changes nothing. Returns the new path.
pub fn move_entry(root: &Path, path: &Path, dest_dir: &Path) -> Result<String> {
    let from = movable_entry(root, path)?;
    let name = from
        .file_name()
        .ok_or_else(|| NgyError::InvalidInput(format!("{} has no name", path.display())))?;
    let dest = destination_folder(root, dest_dir)?;
    let display = dest_dir.join(name);
    let to = dest.join(name);
    if to == from {
        // Nothing moves; answer with the path it already has, not one through a symlinked folder.
        return Ok(path.to_string_lossy().into_owned());
    }
    // A symlink to a folder is moved as the link, so only a real folder can contain its destination.
    if dest.starts_with(&from) && fs::symlink_metadata(&from).is_ok_and(|m| m.is_dir()) {
        return Err(NgyError::InvalidInput(format!(
            "{} cannot be moved into itself",
            path.display()
        )));
    }
    if fs::symlink_metadata(&to).is_ok() {
        return Err(NgyError::AlreadyExists(format!(
            "{} already exists",
            display.display()
        )));
    }
    rename_no_replace(&from, &to).map_err(|e| match e.kind() {
        std::io::ErrorKind::AlreadyExists => {
            NgyError::AlreadyExists(format!("{} already exists", display.display()))
        }
        _ => NgyError::from_io(path, &e),
    })?;
    Ok(display.to_string_lossy().into_owned())
}

/// The name of copy number `n` (1 or more) of `name`: `a copy.txt`, `a copy 2.txt`. A
/// folder's name has no extension to keep apart (`v1.2` is not `v1` and `2`).
fn copy_name(name: &str, n: u32, is_dir: bool) -> String {
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 && !is_dir => name.split_at(i),
        _ => (name, ""),
    };
    if n <= 1 {
        format!("{stem} copy{ext}")
    } else {
        format!("{stem} copy {n}{ext}")
    }
}

/// The most copies of one name tried before giving up.
const MAX_COPIES: u32 = 1000;

/// Copies a file or folder (with everything in it) into the folder `dest_dir`. The
/// copy keeps the name, or becomes `name copy`, `name copy 2`, ... when that is taken,
/// as it is when copying into the folder the entry is already in. Never overwrites. A
/// folder cannot be copied into itself; `.git` folders inside a copied folder are left
/// out, and symlinks are copied as links. Returns the new path.
pub fn copy_entry(root: &Path, path: &Path, dest_dir: &Path) -> Result<String> {
    let from = movable_entry(root, path)?;
    let name = from
        .file_name()
        .ok_or_else(|| NgyError::InvalidInput(format!("{} has no name", path.display())))?
        .to_string_lossy()
        .into_owned();
    let dest = destination_folder(root, dest_dir)?;
    let is_dir = fs::symlink_metadata(&from)
        .map_err(|e| NgyError::from_io(path, &e))?
        .is_dir();
    if is_dir && dest.starts_with(&from) {
        return Err(NgyError::InvalidInput(format!(
            "{} cannot be copied into itself",
            path.display()
        )));
    }
    for n in 0..=MAX_COPIES {
        let candidate = if n == 0 {
            name.clone()
        } else {
            copy_name(&name, n, is_dir)
        };
        let to = dest.join(&candidate);
        if fs::symlink_metadata(&to).is_ok() {
            continue;
        }
        let mut folders = Vec::new();
        let copied = copy_tree(&from, &to, &mut folders).and_then(|()| {
            // Folders get their permissions last, so a read-only one never blocks filling or cleaning up.
            folders
                .iter()
                .try_for_each(|(path, perms)| fs::set_permissions(path, perms.clone()))
        });
        return match copied {
            Ok(()) => Ok(dest_dir.join(candidate).to_string_lossy().into_owned()),
            // Created by someone else since the check: take the next name.
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => {
                // Leave no half-made copy behind.
                match fs::symlink_metadata(&to) {
                    Ok(m) if m.is_dir() => drop(fs::remove_dir_all(&to)),
                    Ok(_) => drop(fs::remove_file(&to)),
                    Err(_) => {}
                }
                Err(NgyError::from_io(path, &e))
            }
        };
    }
    Err(NgyError::AlreadyExists(format!(
        "Too many copies of {name} already exist"
    )))
}

/// Copies `from` to `to`, which must not exist. Folders made on the way are listed in `folders`,
/// innermost first, with the permissions they are to get once everything is copied.
fn copy_tree(
    from: &Path,
    to: &Path,
    folders: &mut Vec<(PathBuf, fs::Permissions)>,
) -> std::io::Result<()> {
    let meta = fs::symlink_metadata(from)?;
    let kind = meta.file_type();
    if kind.is_symlink() {
        copy_symlink(from, to)
    } else if kind.is_dir() {
        fs::create_dir(to)?;
        for item in fs::read_dir(from)? {
            let item = item?;
            if is_git_dir(item.file_name()) {
                continue;
            }
            // An entry that exists inside the new folder is not the top-level name being taken: it
            // must not make the caller try the next name and leave this half-made folder behind.
            copy_tree(&item.path(), &to.join(item.file_name()), folders).map_err(|e| {
                if e.kind() == std::io::ErrorKind::AlreadyExists {
                    std::io::Error::other(e)
                } else {
                    e
                }
            })?;
        }
        folders.push((to.to_path_buf(), meta.permissions()));
        Ok(())
    } else if kind.is_file() {
        let mut source = fs::File::open(from)?;
        let mut target = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(to)?;
        std::io::copy(&mut source, &mut target)?;
        drop(target);
        fs::set_permissions(to, meta.permissions())
    } else {
        // A socket or a pipe: opening a pipe would wait for a writer for ever.
        Err(std::io::Error::new(
            std::io::ErrorKind::Unsupported,
            format!("{} is not a regular file", from.display()),
        ))
    }
}

#[cfg(unix)]
fn copy_symlink(from: &Path, to: &Path) -> std::io::Result<()> {
    std::os::unix::fs::symlink(fs::read_link(from)?, to)
}

#[cfg(not(unix))]
fn copy_symlink(from: &Path, _: &Path) -> std::io::Result<()> {
    Err(std::io::Error::new(
        std::io::ErrorKind::Unsupported,
        format!(
            "{} is a symlink, which cannot be copied here",
            from.display()
        ),
    ))
}

/// `rename` that fails instead of replacing an entry created at `to` after the
/// check above, as by an agent writing files at the same moment.
#[cfg(target_os = "macos")]
fn rename_no_replace(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let c = |p: &Path| CString::new(p.as_os_str().as_bytes()).map_err(std::io::Error::other);
    let (from, to) = (c(from)?, c(to)?);
    // SAFETY: both are valid NUL-terminated paths that outlive the call.
    if unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) } == 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}

#[cfg(not(target_os = "macos"))]
fn rename_no_replace(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::rename(from, to)
}

#[cfg(unix)]
fn same_file(a: &fs::Metadata, b: &fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    a.dev() == b.dev() && a.ino() == b.ino()
}

#[cfg(not(unix))]
fn same_file(_: &fs::Metadata, _: &fs::Metadata) -> bool {
    false
}

/// Moves a file or folder (with everything in it) to the system Trash, where
/// it can be restored. Never deletes for good: where there is no Trash to use,
/// it fails with `Unsupported`.
pub fn delete_entry(root: &Path, path: &Path) -> Result<()> {
    let real = movable_entry(root, path)?;
    trash(&real).map_err(|e| match e {
        NgyError::Io(msg) => NgyError::Io(format!(
            "Could not move {} to the Trash: {msg}",
            path.display()
        )),
        other => other,
    })
}

#[cfg(target_os = "macos")]
fn trash(path: &Path) -> Result<()> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};
    let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .map_err(|e| NgyError::Io(e.localizedDescription().to_string()))
}

#[cfg(not(target_os = "macos"))]
fn trash(_path: &Path) -> Result<()> {
    Err(NgyError::Unsupported(
        "Moving to the Trash is only supported on macOS for now".into(),
    ))
}

/// The most paths `files_among` looks at.
const MAX_FILES_AMONG: usize = 64;

/// The entries of `paths` that are files, in order: for files dropped on the window, which
/// may hold folders too and live anywhere on disk. Only absolute paths count. A symlink to a
/// file comes back as the file it points at, because opening it needs the real folder. Says
/// nothing about a path that is not a file, or cannot be looked at.
pub fn files_among(paths: &[String]) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    paths
        .iter()
        .take(MAX_FILES_AMONG)
        .filter_map(|p| {
            let path = Path::new(p);
            if !path.is_absolute() {
                return None;
            }
            if fs::symlink_metadata(path).ok()?.is_symlink() {
                let real = fs::canonicalize(path).ok()?;
                return real.is_file().then(|| real.to_string_lossy().into_owned());
            }
            path.is_file().then(|| p.clone())
        })
        // A file dropped together with a link to it is one file, one tab.
        .filter(|p| seen.insert(p.clone()))
        .collect()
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
    // Unique per call: two saves of one file at once must not share a temp file.
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let tmp = dir.join(format!(
        ".{}.ngytree-{}-{}.tmp",
        name.to_string_lossy(),
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let written = (|| {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)?;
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
    fn concurrent_saves_of_one_file_never_tear_it_or_leave_temp_files() {
        let dir = tempdir().unwrap();
        let target = dir.path().join("app.ts");
        fs::write(&target, "old").unwrap();
        let payloads: Vec<String> = (0..8).map(|i| format!("{i}").repeat(200_000)).collect();
        std::thread::scope(|scope| {
            for payload in &payloads {
                let target = &target;
                scope.spawn(move || {
                    for _ in 0..10 {
                        write_atomic(target, payload.as_bytes()).unwrap();
                    }
                });
            }
        });
        let result = fs::read_to_string(&target).unwrap();
        assert!(
            payloads.contains(&result),
            "the file holds one whole payload"
        );
        let names: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .map(|e| e.file_name())
            .collect();
        assert_eq!(names, ["app.ts"], "no temp file is left behind");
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

    fn flags(entries: &[DirEntryInfo]) -> Vec<(&str, bool, bool)> {
        entries
            .iter()
            .map(|e| (e.name.as_str(), e.ignored, e.system))
            .collect()
    }

    #[test]
    fn marks_system_files_even_outside_a_repo() {
        let d = tempdir().unwrap();
        let r = d.path();
        fs::write(r.join(".DS_Store"), "").unwrap();
        fs::write(r.join("._notes.txt"), "").unwrap();
        fs::write(r.join("Thumbs.db"), "").unwrap();
        fs::write(r.join("notes.txt"), "").unwrap();
        let got = list_dir(r, r).unwrap();
        assert_eq!(
            flags(&got),
            [
                ("._notes.txt", false, true),
                (".DS_Store", false, true),
                ("notes.txt", false, false),
                ("Thumbs.db", false, true),
            ]
        );
    }

    #[test]
    fn marks_what_git_ignores_and_what_is_inside() {
        let d = tempdir().unwrap();
        let r = d.path();
        let git = |args: &[&str]| {
            let out = std::process::Command::new("git")
                .args(args)
                .current_dir(r)
                .output()
                .unwrap();
            assert!(out.status.success(), "git {args:?}");
        };
        git(&["init", "-q"]);
        fs::write(r.join(".gitignore"), "*.log\nbuild/\n\\[x].tmp\n:odd.tmp\n").unwrap();
        fs::write(r.join("a.log"), "").unwrap();
        fs::write(r.join("kept.log"), "").unwrap();
        fs::write(r.join("a.txt"), "").unwrap();
        fs::write(r.join("[x].tmp"), "").unwrap();
        fs::write(r.join(":odd.tmp"), "").unwrap();
        fs::create_dir_all(r.join("build/out")).unwrap();
        fs::write(r.join("build/out/app.js"), "").unwrap();
        // A tracked file that matches a pattern is not ignored.
        git(&["add", "-f", "kept.log"]);

        let top = list_dir(r, r).unwrap();
        assert_eq!(
            flags(&top),
            [
                ("build", true, false),
                (".gitignore", false, false),
                (":odd.tmp", true, false),
                ("[x].tmp", true, false),
                ("a.log", true, false),
                ("a.txt", false, false),
                ("kept.log", false, false),
            ]
        );
        let inside = list_dir(r, &r.join("build/out")).unwrap();
        assert_eq!(flags(&inside), [("app.js", true, false)]);
    }

    #[test]
    fn names_copies_after_the_original_and_keeps_the_extension() {
        assert_eq!(copy_name("a.txt", 1, false), "a copy.txt");
        assert_eq!(copy_name("a.txt", 2, false), "a copy 2.txt");
        assert_eq!(copy_name("archive.tar.gz", 1, false), "archive.tar copy.gz");
        assert_eq!(copy_name(".env", 1, false), ".env copy");
        assert_eq!(copy_name("Makefile", 3, false), "Makefile copy 3");
        // A folder has no extension.
        assert_eq!(copy_name("v1.2", 1, true), "v1.2 copy");
    }

    #[test]
    fn copies_a_file_beside_itself_and_into_other_folders() {
        let d = tempdir().unwrap();
        let r = d.path();
        fs::create_dir(r.join("sub")).unwrap();
        fs::write(r.join("a.txt"), "one").unwrap();

        let first = copy_entry(r, &r.join("a.txt"), r).unwrap();
        assert_eq!(first, r.join("a copy.txt").to_string_lossy());
        let second = copy_entry(r, &r.join("a.txt"), r).unwrap();
        assert_eq!(second, r.join("a copy 2.txt").to_string_lossy());
        assert_eq!(fs::read_to_string(r.join("a copy 2.txt")).unwrap(), "one");

        // Into another folder the name stays, until it is taken there.
        let moved = copy_entry(r, &r.join("a.txt"), &r.join("sub")).unwrap();
        assert_eq!(moved, r.join("sub/a.txt").to_string_lossy());
        let again = copy_entry(r, &r.join("a.txt"), &r.join("sub")).unwrap();
        assert_eq!(again, r.join("sub/a copy.txt").to_string_lossy());
        assert_eq!(fs::read_to_string(r.join("a.txt")).unwrap(), "one");
    }

    #[test]
    fn copies_a_folder_with_what_is_inside_but_not_a_nested_git_folder() {
        let d = tempdir().unwrap();
        let r = d.path();
        fs::create_dir_all(r.join("pkg/deep/er")).unwrap();
        fs::create_dir_all(r.join("pkg/.git")).unwrap();
        fs::write(r.join("pkg/.git/HEAD"), "x").unwrap();
        fs::write(r.join("pkg/top.txt"), "top").unwrap();
        fs::write(r.join("pkg/deep/er/leaf.txt"), "leaf").unwrap();
        fs::create_dir(r.join("pkg/empty")).unwrap();

        let copy = copy_entry(r, &r.join("pkg"), r).unwrap();
        assert_eq!(copy, r.join("pkg copy").to_string_lossy());
        assert_eq!(
            fs::read_to_string(r.join("pkg copy/top.txt")).unwrap(),
            "top"
        );
        assert_eq!(
            fs::read_to_string(r.join("pkg copy/deep/er/leaf.txt")).unwrap(),
            "leaf"
        );
        assert!(r.join("pkg copy/empty").is_dir());
        assert!(!r.join("pkg copy/.git").exists());
        assert!(
            r.join("pkg/.git/HEAD").exists(),
            "the original is untouched"
        );
    }

    #[cfg(unix)]
    #[test]
    fn copies_a_read_only_folder_with_its_contents_and_keeps_it_read_only() {
        use std::os::unix::fs::PermissionsExt;
        let d = tempdir().unwrap();
        let r = d.path();
        fs::create_dir_all(r.join("pkg/ro/inner")).unwrap();
        fs::write(r.join("pkg/ro/inner/a.txt"), "a").unwrap();
        fs::write(r.join("pkg/ro/b.txt"), "b").unwrap();
        fs::set_permissions(r.join("pkg/ro"), fs::Permissions::from_mode(0o555)).unwrap();

        let result = copy_entry(r, &r.join("pkg"), r);
        // Put the permissions back before asserting, so the temp dir can always be removed.
        let copy_mode = fs::metadata(r.join("pkg copy/ro"))
            .map(|m| m.permissions().mode() & 0o777)
            .ok();
        for dir in ["pkg/ro", "pkg copy/ro"] {
            let _ = fs::set_permissions(r.join(dir), fs::Permissions::from_mode(0o755));
        }
        result.unwrap();
        assert_eq!(copy_mode, Some(0o555));
        assert_eq!(
            fs::read_to_string(r.join("pkg copy/ro/inner/a.txt")).unwrap(),
            "a"
        );
        assert_eq!(
            fs::read_to_string(r.join("pkg copy/ro/b.txt")).unwrap(),
            "b"
        );
    }

    #[cfg(unix)]
    #[test]
    fn copies_a_symlink_as_a_link() {
        let d = tempdir().unwrap();
        let r = d.path();
        fs::write(r.join("real.txt"), "x").unwrap();
        std::os::unix::fs::symlink("real.txt", r.join("link")).unwrap();
        copy_entry(r, &r.join("link"), r).unwrap();
        let copy = r.join("link copy");
        assert!(
            fs::symlink_metadata(&copy)
                .unwrap()
                .file_type()
                .is_symlink()
        );
        assert_eq!(fs::read_link(&copy).unwrap(), Path::new("real.txt"));
    }

    #[test]
    fn will_not_copy_a_folder_into_itself_or_into_git_or_the_root_itself() {
        let d = tempdir().unwrap();
        let r = d.path();
        fs::create_dir_all(r.join("a/b")).unwrap();
        fs::create_dir(r.join(".git")).unwrap();
        fs::write(r.join("f.txt"), "").unwrap();
        assert!(matches!(
            copy_entry(r, &r.join("a"), &r.join("a/b")),
            Err(NgyError::InvalidInput(_))
        ));
        assert!(!r.join("a/b/a").exists());
        assert!(matches!(
            copy_entry(r, &r.join("f.txt"), &r.join(".git")),
            Err(NgyError::InvalidInput(_))
        ));
        assert!(matches!(
            copy_entry(r, &r.join(".git"), r),
            Err(NgyError::InvalidInput(_))
        ));
        // The root has no folder inside the repo to be copied from.
        assert!(copy_entry(r, r, r).is_err());
        assert!(matches!(
            copy_entry(r, &r.join("f.txt"), &r.join("f.txt")),
            Err(NgyError::InvalidInput(_))
        ));
        assert!(matches!(
            copy_entry(r, &r.join("missing.txt"), r),
            Err(NgyError::NotFound(_))
        ));
    }

    #[test]
    fn will_not_copy_to_or_from_outside_the_root() {
        let d = tempdir().unwrap();
        let root = d.path().join("repo");
        fs::create_dir(&root).unwrap();
        fs::write(d.path().join("secret.txt"), "x").unwrap();
        fs::write(root.join("a.txt"), "x").unwrap();
        assert!(matches!(
            copy_entry(&root, &d.path().join("secret.txt"), &root),
            Err(NgyError::OutsideRoot(_))
        ));
        assert!(matches!(
            copy_entry(&root, &root.join("a.txt"), d.path()),
            Err(NgyError::OutsideRoot(_))
        ));
        assert!(!d.path().join("a.txt").exists());
    }

    #[test]
    fn picks_the_files_out_of_dropped_paths() {
        let d = tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        fs::create_dir(r.join("folder")).unwrap();
        fs::write(r.join("a.txt"), "").unwrap();
        fs::write(r.join("b.png"), "").unwrap();
        let path = |name: &str| r.join(name).to_string_lossy().into_owned();
        let got = files_among(&[
            path("a.txt"),
            path("folder"),
            path("missing.txt"),
            "relative.txt".into(),
            path("b.png"),
        ]);
        assert_eq!(got, [path("a.txt"), path("b.png")]);
    }

    #[cfg(unix)]
    #[test]
    fn resolves_a_dropped_symlink_to_its_file() {
        let d = tempdir().unwrap();
        let r = d.path().canonicalize().unwrap();
        fs::create_dir(r.join("real")).unwrap();
        fs::write(r.join("real/a.txt"), "").unwrap();
        std::os::unix::fs::symlink(r.join("real/a.txt"), r.join("link.txt")).unwrap();
        std::os::unix::fs::symlink(r.join("real"), r.join("link-dir")).unwrap();
        std::os::unix::fs::symlink(r.join("nowhere"), r.join("dangling")).unwrap();
        let path = |name: &str| r.join(name).to_string_lossy().into_owned();
        let got = files_among(&[path("link.txt"), path("link-dir"), path("dangling")]);
        assert_eq!(got, [path("real/a.txt")]);
        // The file and a link to it are one file.
        let both = files_among(&[path("real/a.txt"), path("link.txt")]);
        assert_eq!(both, [path("real/a.txt")]);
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
    fn renames_within_the_folder_without_overwriting() {
        let d = tempdir().unwrap();
        let r = d.path();
        fs::create_dir_all(r.join("src/old")).unwrap();
        fs::write(r.join("src/a.ts"), "a").unwrap();
        fs::write(r.join("src/b.ts"), "b").unwrap();
        fs::write(r.join("src/old/x.ts"), "x").unwrap();

        let p = rename_entry(r, &r.join("src/a.ts"), "c.ts").unwrap();
        assert_eq!(Path::new(&p), r.join("src/c.ts"));
        assert_eq!(fs::read_to_string(r.join("src/c.ts")).unwrap(), "a");
        assert!(!r.join("src/a.ts").exists());
        // A folder moves with what is in it.
        rename_entry(r, &r.join("src/old"), "new").unwrap();
        assert!(r.join("src/new/x.ts").is_file());

        assert!(matches!(
            rename_entry(r, &r.join("src/c.ts"), "b.ts"),
            Err(NgyError::AlreadyExists(_))
        ));
        assert_eq!(fs::read_to_string(r.join("src/b.ts")).unwrap(), "b");
        for bad in ["", "x/y", "..", ".git", ".GIT", "a\\b"] {
            assert!(
                matches!(
                    rename_entry(r, &r.join("src/c.ts"), bad),
                    Err(NgyError::InvalidInput(_))
                ),
                "{bad:?}"
            );
        }
        // Only the case changes: allowed, on case-insensitive disks too.
        let p = rename_entry(r, &r.join("src/c.ts"), "C.ts").unwrap();
        assert_eq!(Path::new(&p), r.join("src/C.ts"));
        assert!(
            fs::read_dir(r.join("src"))
                .unwrap()
                .any(|e| e.unwrap().file_name() == "C.ts")
        );
        // A hard link to the same file under another name still counts as taken.
        fs::hard_link(r.join("src/C.ts"), r.join("src/link.ts")).unwrap();
        assert!(matches!(
            rename_entry(r, &r.join("src/C.ts"), "link.ts"),
            Err(NgyError::AlreadyExists(_))
        ));
        assert!(r.join("src/C.ts").exists());
        assert!(matches!(
            rename_entry(r, &r.join("src/missing.ts"), "m.ts"),
            Err(NgyError::NotFound(_))
        ));
    }

    #[test]
    fn will_not_rename_or_delete_the_root_git_or_outside() {
        let d = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let r = d.path();
        fs::create_dir(r.join(".git")).unwrap();
        fs::write(outside.path().join("o.txt"), "o").unwrap();
        assert!(rename_entry(r, r, "other").is_err());
        assert!(delete_entry(r, r).is_err());
        assert!(matches!(
            rename_entry(r, &r.join(".git"), "git"),
            Err(NgyError::InvalidInput(_))
        ));
        assert!(matches!(
            delete_entry(r, &r.join(".git")),
            Err(NgyError::InvalidInput(_))
        ));
        fs::write(r.join(".git/HEAD"), "ref").unwrap();
        for inside in [".GIT", ".git/HEAD"] {
            assert!(
                matches!(
                    delete_entry(r, &r.join(inside)),
                    Err(NgyError::InvalidInput(_))
                ),
                "{inside}"
            );
        }
        assert!(r.join(".git/HEAD").exists());
        assert!(matches!(
            delete_entry(r, &outside.path().join("o.txt")),
            Err(NgyError::OutsideRoot(_))
        ));
        assert!(matches!(
            rename_entry(r, &r.join("../x"), "y"),
            Err(NgyError::OutsideRoot(_) | NgyError::NotFound(_))
        ));
        assert!(outside.path().join("o.txt").exists());
    }

    #[test]
    fn moves_into_another_folder_without_overwriting() {
        let d = tempdir().unwrap();
        let r = d.path();
        fs::create_dir_all(r.join("src/old")).unwrap();
        fs::create_dir_all(r.join("lib")).unwrap();
        fs::write(r.join("src/a.ts"), "a").unwrap();
        fs::write(r.join("src/old/x.ts"), "x").unwrap();
        fs::write(r.join("lib/a.ts"), "other").unwrap();

        // A name already taken at the destination is refused, nothing is lost.
        assert!(matches!(
            move_entry(r, &r.join("src/a.ts"), &r.join("lib")),
            Err(NgyError::AlreadyExists(_))
        ));
        assert_eq!(fs::read_to_string(r.join("src/a.ts")).unwrap(), "a");
        assert_eq!(fs::read_to_string(r.join("lib/a.ts")).unwrap(), "other");

        // A file moves; a folder moves with what is in it; the root takes entries too.
        fs::remove_file(r.join("lib/a.ts")).unwrap();
        let p = move_entry(r, &r.join("src/a.ts"), &r.join("lib")).unwrap();
        assert_eq!(Path::new(&p), r.join("lib/a.ts"));
        assert!(!r.join("src/a.ts").exists());
        move_entry(r, &r.join("src/old"), r).unwrap();
        assert!(r.join("old/x.ts").is_file());

        // Into the folder it is already in: no change, and the path comes back as given.
        let same = move_entry(r, &r.join("lib/a.ts"), &r.join("lib")).unwrap();
        assert_eq!(Path::new(&same), r.join("lib/a.ts"));
        assert!(r.join("lib/a.ts").is_file());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(r.join("lib"), r.join("alias")).unwrap();
            let same = move_entry(r, &r.join("lib/a.ts"), &r.join("alias")).unwrap();
            assert_eq!(Path::new(&same), r.join("lib/a.ts"));
        }
    }

    #[test]
    fn move_refuses_a_folder_into_itself_files_as_folders_and_places_outside() {
        let d = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let r = d.path();
        fs::create_dir_all(r.join("a/b")).unwrap();
        fs::create_dir_all(r.join(".git")).unwrap();
        fs::write(r.join("f.txt"), "f").unwrap();
        for (from, to) in [("a", "a"), ("a", "a/b"), ("f.txt", "f.txt")] {
            assert!(
                matches!(
                    move_entry(r, &r.join(from), &r.join(to)),
                    Err(NgyError::InvalidInput(_))
                ),
                "{from} -> {to}"
            );
        }
        assert!(matches!(
            move_entry(r, &r.join("f.txt"), &r.join(".git")),
            Err(NgyError::InvalidInput(_))
        ));
        assert!(matches!(
            move_entry(r, &r.join(".git"), &r.join("a")),
            Err(NgyError::InvalidInput(_))
        ));
        assert!(matches!(
            move_entry(r, &r.join("f.txt"), outside.path()),
            Err(NgyError::OutsideRoot(_))
        ));
        assert!(matches!(
            move_entry(r, outside.path(), &r.join("a")),
            Err(NgyError::OutsideRoot(_))
        ));
        assert!(r.join("f.txt").is_file() && r.join("a/b").is_dir());
    }

    #[cfg(unix)]
    #[test]
    fn renames_a_symlink_not_its_target() {
        let d = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let r = d.path();
        fs::write(outside.path().join("t.txt"), "t").unwrap();
        std::os::unix::fs::symlink(outside.path().join("t.txt"), r.join("link")).unwrap();
        rename_entry(r, &r.join("link"), "link2").unwrap();
        assert!(fs::symlink_metadata(r.join("link2")).unwrap().is_symlink());
        assert!(outside.path().join("t.txt").exists());
    }

    #[test]
    fn delete_moves_to_the_trash_or_leaves_the_file() {
        let d = tempdir().unwrap();
        let r = d.path();
        fs::write(r.join("gone.txt"), "x").unwrap();
        match delete_entry(r, &r.join("gone.txt")) {
            Ok(()) => assert!(!r.join("gone.txt").exists()),
            // No Trash here (another system, or a sandbox without access to it):
            // the file must still be there, never deleted for good.
            Err(e) => {
                eprintln!("trash unavailable: {e:?}");
                assert!(r.join("gone.txt").exists());
            }
        }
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
        write_file(r, &f, "行1\r\n行2\r\n", "Shift_JIS", false, None).unwrap();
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
        assert!(write_file(r, &f, "😀", "Shift_JIS", false, None).is_err());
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
        write_file(r, &f, "new content", "UTF-8", false, None).unwrap();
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

    fn stamp_of_text(c: FileContent) -> FileStamp {
        match c {
            FileContent::Text(t) => FileStamp {
                size: t.size,
                modified: t.modified.expect("a file read has a modified time"),
            },
            other => panic!("expected text, got {other:?}"),
        }
    }

    #[test]
    fn write_refuses_when_the_file_changed_since_it_was_read() {
        let d = tempdir().unwrap();
        let r = d.path();
        let f = r.join("a.txt");
        fs::write(&f, "v1").unwrap();
        let read = stamp_of_text(read_file(r, &f, None).unwrap());
        assert_eq!(stamp(r, &f).unwrap(), Some(read));

        // Someone else rewrites the file: the size differs, so the stamp does too.
        fs::write(&f, "changed elsewhere").unwrap();
        assert!(matches!(
            write_file(r, &f, "mine", "UTF-8", false, Some(read)),
            Err(NgyError::Conflict(_))
        ));
        assert_eq!(fs::read_to_string(&f).unwrap(), "changed elsewhere");

        // Saving against the current stamp works and returns the new one.
        let now = stamp(r, &f).unwrap().unwrap();
        let after = write_file(r, &f, "mine", "UTF-8", false, Some(now)).unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "mine");
        assert_eq!(stamp(r, &f).unwrap(), Some(after));
    }

    #[test]
    fn stamp_of_a_missing_file_is_none() {
        let d = tempdir().unwrap();
        let r = d.path();
        assert_eq!(stamp(r, &r.join("gone.txt")).unwrap(), None);
        assert_eq!(stamp(r, r).unwrap(), None);
    }

    #[test]
    fn write_requires_an_existing_file() {
        let d = tempdir().unwrap();
        let r = d.path();
        assert!(matches!(
            write_file(r, &r.join("nope.txt"), "x", "UTF-8", false, None),
            Err(NgyError::NotFound(_))
        ));
    }
}
