//! Image, video and audio files for the viewer. The webview loads them by URL,
//! a byte range at a time, so a video can seek without being read whole.

use crate::fs::resolve_existing;
use ngytree_shared::{NgyError, Result};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

/// Extensions the viewer opens, and the MIME type each is served as. Only
/// formats a system webview commonly plays. Keep in step with `KINDS` in
/// `apps/src/entities/file/lib/media.ts`.
const MEDIA_TYPES: &[(&str, &str)] = &[
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("gif", "image/gif"),
    ("webp", "image/webp"),
    ("avif", "image/avif"),
    ("svg", "image/svg+xml"),
    ("bmp", "image/bmp"),
    ("ico", "image/x-icon"),
    ("mp4", "video/mp4"),
    ("m4v", "video/x-m4v"),
    ("mov", "video/quicktime"),
    ("webm", "video/webm"),
    ("mp3", "audio/mpeg"),
    ("m4a", "audio/mp4"),
    ("aac", "audio/aac"),
    ("wav", "audio/wav"),
    ("flac", "audio/flac"),
    ("ogg", "audio/ogg"),
    ("oga", "audio/ogg"),
    ("opus", "audio/ogg"),
];

/// The most bytes one ranged read returns. A player asks again for the rest,
/// so a long video never sits in memory whole.
pub const MAX_RANGE_BYTES: u64 = 1024 * 1024;

/// A read without a range (how an image loads) is refused above this size.
pub const MAX_WHOLE_BYTES: u64 = 256 * 1024 * 1024;

/// The MIME type `path` is served as, or `None` when it is not a media file the viewer opens.
pub fn mime_type(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    MEDIA_TYPES
        .iter()
        .find(|(e, _)| *e == ext)
        .map(|(_, mime)| *mime)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MediaBody {
    /// The whole file.
    Whole(Vec<u8>),
    /// Bytes `start..=end` of a file of `total` bytes.
    Part {
        start: u64,
        end: u64,
        total: u64,
        bytes: Vec<u8>,
    },
    /// The range asked for starts past the end of a file of `total` bytes.
    Unsatisfiable { total: u64 },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Media {
    pub mime: &'static str,
    pub body: MediaBody,
}

/// The first range of an HTTP `Range` header, for a file of `total` bytes, as
/// inclusive `(start, end)`. `None` when the header is not a byte range we
/// read (it is then ignored and the whole file sent); `Some(None)` when the
/// range starts past the end. Players ask for one range at a time, so any
/// further ranges are dropped.
fn parse_range(header: &str, total: u64) -> Option<Option<(u64, u64)>> {
    // The unit is case-insensitive.
    let header = header.trim();
    let spec = header
        .get(..6)
        .filter(|unit| unit.eq_ignore_ascii_case("bytes="))
        .and(header.get(6..))?;
    let first = spec.split(',').next()?.trim();
    let (from, to) = first.split_once('-')?;
    let (from, to) = (from.trim(), to.trim());
    if from.is_empty() {
        // `bytes=-n`: the last n bytes.
        let n: u64 = to.parse().ok()?;
        if n == 0 || total == 0 {
            return Some(None);
        }
        return Some(Some((total.saturating_sub(n), total - 1)));
    }
    let start: u64 = from.parse().ok()?;
    let end = if to.is_empty() {
        u64::MAX
    } else {
        to.parse().ok()?
    };
    if end < start {
        return None;
    }
    if start >= total {
        return Some(None);
    }
    Some(Some((start, end.min(total - 1))))
}

/// Reads a media file inside `root`: the bytes `range` (an HTTP `Range`
/// header) asks for, at most [`MAX_RANGE_BYTES`] of them, or the whole file
/// without one. Refuses files that are not media, the one a symlink points at
/// included, so this cannot be used to read the repo's other files.
pub fn read_media(root: &Path, path: &Path, range: Option<&str>) -> Result<Media> {
    let not_media = || {
        NgyError::Unsupported(format!(
            "{} is not an image, video or audio file",
            path.display()
        ))
    };
    mime_type(path).ok_or_else(not_media)?;
    let resolved = resolve_existing(root, path)?;
    // Served as what the file really is: `logo.png -> logo.svg` is an SVG.
    let mime = mime_type(&resolved).ok_or_else(not_media)?;
    // Checked before opening: opening a FIFO would wait for a writer.
    let meta = fs::metadata(&resolved).map_err(|e| NgyError::from_io(path, &e))?;
    if !meta.is_file() {
        return Err(NgyError::InvalidInput(format!(
            "{} is not a file",
            path.display()
        )));
    }
    let total = meta.len();
    let mut file = fs::File::open(&resolved).map_err(|e| NgyError::from_io(path, &e))?;
    let io = |e: std::io::Error| NgyError::from_io(path, &e);
    let body = match range.and_then(|r| parse_range(r, total)) {
        None => {
            if total > MAX_WHOLE_BYTES {
                return Err(NgyError::Unsupported(format!(
                    "{} is too large to load whole",
                    path.display()
                )));
            }
            let mut bytes = Vec::new();
            file.read_to_end(&mut bytes).map_err(io)?;
            MediaBody::Whole(bytes)
        }
        Some(None) => MediaBody::Unsatisfiable { total },
        Some(Some((start, end))) => {
            let end = end.min(start + MAX_RANGE_BYTES - 1);
            file.seek(SeekFrom::Start(start)).map_err(io)?;
            let mut bytes = Vec::new();
            file.take(end - start + 1)
                .read_to_end(&mut bytes)
                .map_err(io)?;
            if bytes.is_empty() {
                // The file shrank since its size was read.
                MediaBody::Unsatisfiable { total: start }
            } else {
                MediaBody::Part {
                    start,
                    end: start + bytes.len() as u64 - 1,
                    total,
                    bytes,
                }
            }
        }
    };
    Ok(Media { mime, body })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn knows_common_formats_in_any_case() {
        assert_eq!(mime_type(Path::new("a/b.PNG")), Some("image/png"));
        assert_eq!(mime_type(Path::new("clip.mov")), Some("video/quicktime"));
        assert_eq!(mime_type(Path::new("song.mp3")), Some("audio/mpeg"));
        assert_eq!(mime_type(Path::new("icon.svg")), Some("image/svg+xml"));
        assert_eq!(mime_type(Path::new("main.ts")), None);
        assert_eq!(mime_type(Path::new("png")), None);
        assert_eq!(mime_type(Path::new(".env")), None);
    }

    #[test]
    fn parses_byte_ranges() {
        assert_eq!(parse_range("bytes=0-1", 10), Some(Some((0, 1))));
        assert_eq!(parse_range("bytes=4-", 10), Some(Some((4, 9))));
        assert_eq!(parse_range("bytes=2-99", 10), Some(Some((2, 9))));
        assert_eq!(parse_range("bytes=-3", 10), Some(Some((7, 9))));
        assert_eq!(parse_range("bytes=-30", 10), Some(Some((0, 9))));
        assert_eq!(parse_range(" bytes= 1 - 2 , 5-6", 10), Some(Some((1, 2))));
        assert_eq!(parse_range("Bytes=3-4", 10), Some(Some((3, 4))));
        // Past the end.
        assert_eq!(parse_range("bytes=10-", 10), Some(None));
        assert_eq!(parse_range("bytes=0-", 0), Some(None));
        assert_eq!(parse_range("bytes=-0", 10), Some(None));
        // Not a byte range we read: ignored.
        assert_eq!(parse_range("items=0-1", 10), None);
        assert_eq!(parse_range("bytes=5-2", 10), None);
        assert_eq!(parse_range("bytes=a-b", 10), None);
        assert_eq!(parse_range("bytes=", 10), None);
    }

    #[test]
    fn reads_the_whole_file_or_the_range_asked_for() {
        let d = tempdir().unwrap();
        let r = d.path();
        fs::write(r.join("a.png"), b"0123456789").unwrap();
        let file = r.join("a.png");

        let whole = read_media(r, &file, None).unwrap();
        assert_eq!(whole.mime, "image/png");
        assert_eq!(whole.body, MediaBody::Whole(b"0123456789".to_vec()));

        assert_eq!(
            read_media(r, &file, Some("bytes=2-4")).unwrap().body,
            MediaBody::Part {
                start: 2,
                end: 4,
                total: 10,
                bytes: b"234".to_vec()
            }
        );
        assert_eq!(
            read_media(r, &file, Some("bytes=12-")).unwrap().body,
            MediaBody::Unsatisfiable { total: 10 }
        );
        // A header we do not read sends the whole file.
        assert_eq!(
            read_media(r, &file, Some("bytes=4-1")).unwrap().body,
            MediaBody::Whole(b"0123456789".to_vec())
        );
    }

    #[test]
    fn caps_a_range_so_a_long_video_is_read_in_parts() {
        let d = tempdir().unwrap();
        let r = d.path();
        let file = r.join("clip.mp4");
        let len = MAX_RANGE_BYTES * 2 + 5;
        fs::write(&file, vec![7u8; len as usize]).unwrap();

        let Media { mime, body } = read_media(r, &file, Some("bytes=0-")).unwrap();
        assert_eq!(mime, "video/mp4");
        let MediaBody::Part {
            start,
            end,
            total,
            bytes,
        } = body
        else {
            panic!("expected a part, got {body:?}");
        };
        assert_eq!((start, end, total), (0, MAX_RANGE_BYTES - 1, len));
        assert_eq!(bytes.len() as u64, MAX_RANGE_BYTES);

        let tail = read_media(r, &file, Some(&format!("bytes={}-", len - 2))).unwrap();
        assert_eq!(
            tail.body,
            MediaBody::Part {
                start: len - 2,
                end: len - 1,
                total: len,
                bytes: vec![7, 7]
            }
        );
    }

    #[test]
    fn refuses_other_files_folders_and_paths_outside_the_root() {
        let d = tempdir().unwrap();
        let root = d.path().join("repo");
        fs::create_dir(&root).unwrap();
        fs::write(root.join(".env"), "SECRET=1").unwrap();
        fs::create_dir(root.join("dir.png")).unwrap();
        fs::write(d.path().join("outside.png"), "x").unwrap();

        assert!(matches!(
            read_media(&root, &root.join(".env"), None),
            Err(NgyError::Unsupported(_))
        ));
        assert!(matches!(
            read_media(&root, &root.join("dir.png"), None),
            Err(NgyError::InvalidInput(_))
        ));
        assert!(matches!(
            read_media(&root, &root.join("..").join("outside.png"), None),
            Err(NgyError::OutsideRoot(_))
        ));
        assert!(matches!(
            read_media(&root, &root.join("missing.png"), None),
            Err(NgyError::NotFound(_))
        ));
    }

    #[cfg(unix)]
    #[test]
    fn refuses_a_symlink_that_escapes_the_root() {
        let d = tempdir().unwrap();
        let root = d.path().join("repo");
        fs::create_dir(&root).unwrap();
        fs::write(d.path().join("secret.png"), "x").unwrap();
        std::os::unix::fs::symlink(d.path().join("secret.png"), root.join("link.png")).unwrap();
        assert!(matches!(
            read_media(&root, &root.join("link.png"), None),
            Err(NgyError::OutsideRoot(_))
        ));
    }

    #[cfg(unix)]
    #[test]
    fn serves_a_symlink_as_its_target_and_only_when_that_is_media() {
        let d = tempdir().unwrap();
        let r = d.path();
        fs::write(r.join(".env"), "SECRET=1").unwrap();
        fs::write(r.join("logo.svg"), "<svg/>").unwrap();
        std::os::unix::fs::symlink(r.join(".env"), r.join("env.png")).unwrap();
        std::os::unix::fs::symlink(r.join("logo.svg"), r.join("logo.png")).unwrap();
        assert!(matches!(
            read_media(r, &r.join("env.png"), None),
            Err(NgyError::Unsupported(_))
        ));
        assert_eq!(
            read_media(r, &r.join("logo.png"), None).unwrap().mime,
            "image/svg+xml"
        );
    }

    #[test]
    fn refuses_to_load_a_huge_file_whole_but_serves_its_ranges() {
        let d = tempdir().unwrap();
        let r = d.path();
        let file = r.join("huge.mov");
        // Sparse: no data is written.
        fs::File::create(&file)
            .unwrap()
            .set_len(MAX_WHOLE_BYTES + 1)
            .unwrap();
        assert!(matches!(
            read_media(r, &file, None),
            Err(NgyError::Unsupported(_))
        ));
        assert!(matches!(
            read_media(r, &file, Some("bytes=0-1")).unwrap().body,
            MediaBody::Part {
                start: 0,
                end: 1,
                ..
            }
        ));
    }
}
