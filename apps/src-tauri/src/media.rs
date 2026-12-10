//! The `ngymedia` URL scheme: image, video and audio files for the viewer.
//! Glue over `ngytree_core::media`.
//!
//! A URL is `ngymedia://localhost/<file path>?root=<repo root>`
//! (`http://ngymedia.localhost/...` on Windows), both percent-encoded, as the
//! webview's `convertFileSrc` builds it. Other query parameters are ignored;
//! the viewer adds one to load a file again after it changed on disk.

use ngytree_core::NgyError;
use ngytree_core::media::{self, Media, MediaBody};
use percent_encoding::percent_decode_str;
use std::path::PathBuf;
use tauri::http::{Method, Request, Response, StatusCode, Uri, header};

pub const SCHEME: &str = "ngymedia";

fn decode(text: &str) -> Option<String> {
    percent_decode_str(text)
        .decode_utf8()
        .ok()
        .map(|s| s.into_owned())
}

/// The repo root and the file a URL names.
fn target(uri: &Uri) -> Option<(PathBuf, PathBuf)> {
    let path = decode(uri.path().strip_prefix('/')?).filter(|p| !p.is_empty())?;
    let root = uri
        .query()?
        .split('&')
        .find_map(|pair| pair.strip_prefix("root="))
        .and_then(decode)
        .filter(|r| !r.is_empty())?;
    Some((PathBuf::from(root), PathBuf::from(path)))
}

fn plain(status: StatusCode, message: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(message.as_bytes().to_vec())
        .expect("static headers are valid")
}

fn failure(e: &NgyError) -> Response<Vec<u8>> {
    let status = match e {
        NgyError::NotFound(_) => StatusCode::NOT_FOUND,
        NgyError::OutsideRoot(_) => StatusCode::FORBIDDEN,
        NgyError::Unsupported(_) => StatusCode::UNSUPPORTED_MEDIA_TYPE,
        NgyError::InvalidInput(_) => StatusCode::BAD_REQUEST,
        _ => StatusCode::INTERNAL_SERVER_ERROR,
    };
    plain(status, e.message())
}

fn success(media: Media, with_body: bool) -> Response<Vec<u8>> {
    let builder = Response::builder()
        .header(header::CONTENT_TYPE, media.mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        // An SVG opened as a page of its own must not run its scripts.
        .header(
            header::CONTENT_SECURITY_POLICY,
            "default-src 'none'; style-src 'unsafe-inline'",
        );
    let (builder, bytes) = match media.body {
        MediaBody::Whole(bytes) => (builder.status(StatusCode::OK), bytes),
        MediaBody::Part {
            start,
            end,
            total,
            bytes,
        } => (
            builder.status(StatusCode::PARTIAL_CONTENT).header(
                header::CONTENT_RANGE,
                format!("bytes {start}-{end}/{total}"),
            ),
            bytes,
        ),
        MediaBody::Unsatisfiable { total } => (
            builder
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{total}")),
            Vec::new(),
        ),
    };
    builder
        .header(header::CONTENT_LENGTH, bytes.len())
        .body(if with_body { bytes } else { Vec::new() })
        .expect("headers built from numbers and static text are valid")
}

/// Answers one request. Blocking: it reads the file.
pub fn respond(request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let with_body = match *request.method() {
        Method::GET => true,
        Method::HEAD => false,
        _ => return plain(StatusCode::METHOD_NOT_ALLOWED, "Only GET and HEAD"),
    };
    let Some((root, path)) = target(request.uri()) else {
        return plain(
            StatusCode::BAD_REQUEST,
            "Expected /<file path>?root=<repo root>",
        );
    };
    let range = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok());
    match media::read_media(&root, &path, range) {
        Ok(media) => success(media, with_body),
        Err(e) => {
            if !matches!(e, NgyError::NotFound(_)) {
                log::warn!(target: "ngytree::media", "Could not serve {}: {e}", path.display());
            }
            failure(&e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn url(root: &std::path::Path, file: &std::path::Path, scheme_host: &str) -> String {
        let enc = |p: &std::path::Path| {
            percent_encoding::utf8_percent_encode(
                &p.to_string_lossy(),
                percent_encoding::NON_ALPHANUMERIC,
            )
            .to_string()
        };
        format!("{scheme_host}/{}?root={}&v=1", enc(file), enc(root))
    }

    fn get(uri: &str, range: Option<&str>) -> Response<Vec<u8>> {
        let mut req = Request::builder().method(Method::GET).uri(uri);
        if let Some(r) = range {
            req = req.header(header::RANGE, r);
        }
        respond(&req.body(Vec::new()).unwrap())
    }

    fn head(res: &Response<Vec<u8>>, name: header::HeaderName) -> &str {
        res.headers().get(name).unwrap().to_str().unwrap()
    }

    #[test]
    fn reads_the_file_and_root_from_the_url() {
        let uri: Uri = "ngymedia://localhost/%2FUsers%2Fme%2Fmy%20repo%2Fa%E3%81%82.png?root=%2FUsers%2Fme%2Fmy%20repo&v=3"
            .parse()
            .unwrap();
        assert_eq!(
            target(&uri),
            Some((
                PathBuf::from("/Users/me/my repo"),
                PathBuf::from("/Users/me/my repo/aあ.png")
            ))
        );
        let windows: Uri = "http://ngymedia.localhost/C%3A%5Crepo%5Ca.png?root=C%3A%5Crepo"
            .parse()
            .unwrap();
        assert_eq!(
            target(&windows),
            Some((PathBuf::from("C:\\repo"), PathBuf::from("C:\\repo\\a.png")))
        );
        let no_root: Uri = "ngymedia://localhost/%2Fa.png".parse().unwrap();
        assert_eq!(target(&no_root), None);
    }

    #[test]
    fn serves_whole_files_and_ranges_with_their_headers() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path();
        let file = root.join("clip one.mp4");
        fs::write(&file, b"0123456789").unwrap();
        let uri = url(root, &file, "ngymedia://localhost");

        let whole = get(&uri, None);
        assert_eq!(whole.status(), StatusCode::OK);
        assert_eq!(head(&whole, header::CONTENT_TYPE), "video/mp4");
        assert_eq!(head(&whole, header::ACCEPT_RANGES), "bytes");
        assert_eq!(head(&whole, header::CONTENT_LENGTH), "10");
        assert_eq!(whole.body(), b"0123456789");

        let part = get(&uri, Some("bytes=0-1"));
        assert_eq!(part.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(head(&part, header::CONTENT_RANGE), "bytes 0-1/10");
        assert_eq!(head(&part, header::CONTENT_LENGTH), "2");
        assert_eq!(part.body(), b"01");

        let past = get(&uri, Some("bytes=20-"));
        assert_eq!(past.status(), StatusCode::RANGE_NOT_SATISFIABLE);
        assert_eq!(head(&past, header::CONTENT_RANGE), "bytes */10");

        let windows = get(
            &url(root, &file, "http://ngymedia.localhost"),
            Some("bytes=8-"),
        );
        assert_eq!(windows.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(windows.body(), b"89");

        let req = Request::builder()
            .method(Method::HEAD)
            .uri(&uri)
            .body(Vec::new())
            .unwrap();
        let headed = respond(&req);
        assert_eq!(headed.status(), StatusCode::OK);
        assert_eq!(head(&headed, header::CONTENT_LENGTH), "10");
        assert!(headed.body().is_empty());
    }

    #[test]
    fn refuses_bad_requests_and_files_that_are_not_media() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().join("repo");
        fs::create_dir(&root).unwrap();
        fs::write(root.join("notes.txt"), "secret").unwrap();
        fs::write(d.path().join("outside.png"), "x").unwrap();

        let text = get(
            &url(&root, &root.join("notes.txt"), "ngymedia://localhost"),
            None,
        );
        assert_eq!(text.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);
        let outside = get(
            &url(&root, &d.path().join("outside.png"), "ngymedia://localhost"),
            None,
        );
        assert_eq!(outside.status(), StatusCode::FORBIDDEN);
        let missing = get(
            &url(&root, &root.join("gone.png"), "ngymedia://localhost"),
            None,
        );
        assert_eq!(missing.status(), StatusCode::NOT_FOUND);
        assert_eq!(
            get("ngymedia://localhost/%2Fa.png", None).status(),
            StatusCode::BAD_REQUEST
        );
        let post = Request::builder()
            .method(Method::POST)
            .uri(url(&root, &root.join("a.png"), "ngymedia://localhost"))
            .body(Vec::new())
            .unwrap();
        assert_eq!(respond(&post).status(), StatusCode::METHOD_NOT_ALLOWED);
    }
}
