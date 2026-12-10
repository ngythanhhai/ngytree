//! Text decoding and encoding with BOM handling and auto-detection.

use chardetng::{EncodingDetector, Iso2022JpDetection, Utf8Detection};
use encoding_rs::{Encoding, ISO_2022_JP, UTF_8, UTF_16BE, UTF_16LE};
use ngytree_shared::{NgyError, Result};
use serde::Serialize;

/// Files larger than this are not opened as text.
pub const MAX_TEXT_BYTES: u64 = 10 * 1024 * 1024;

/// How many leading bytes are scanned for NUL when deciding if a file is binary.
const BINARY_SCAN_BYTES: usize = 8000;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct EncodingInfo {
    /// Canonical `encoding_rs` name, accepted by `decode` and `encode`.
    pub name: &'static str,
    pub label: &'static str,
}

const fn enc(name: &'static str, label: &'static str) -> EncodingInfo {
    EncodingInfo { name, label }
}

/// Encodings offered in the UI.
pub const ENCODINGS: &[EncodingInfo] = &[
    enc("UTF-8", "UTF-8"),
    enc("UTF-16LE", "UTF-16 LE"),
    enc("UTF-16BE", "UTF-16 BE"),
    enc("Shift_JIS", "Japanese (Shift JIS)"),
    enc("EUC-JP", "Japanese (EUC-JP)"),
    enc("ISO-2022-JP", "Japanese (ISO-2022-JP)"),
    enc("GBK", "Simplified Chinese (GBK)"),
    enc("gb18030", "Chinese (GB18030)"),
    enc("Big5", "Traditional Chinese (Big5)"),
    enc("EUC-KR", "Korean (EUC-KR)"),
    enc("windows-1252", "Western (Windows 1252)"),
    enc("windows-1258", "Vietnamese (Windows 1258)"),
    enc("windows-1251", "Cyrillic (Windows 1251)"),
    enc("KOI8-R", "Cyrillic (KOI8-R)"),
    enc("ISO-8859-2", "Central European (ISO 8859-2)"),
];

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct TextFile {
    pub text: String,
    /// Canonical name of the encoding the bytes were decoded with.
    pub encoding: String,
    /// The file started with a byte order mark that matches `encoding`.
    pub bom: bool,
    /// The encoding was guessed, not requested.
    pub detected: bool,
    /// Some bytes were invalid for `encoding` and were replaced with U+FFFD.
    /// Saving such text would corrupt the file, so callers must treat it as read-only.
    pub lossy: bool,
    pub size: u64,
    /// Last modification of the file the text was read from, in milliseconds
    /// since the Unix epoch. Absent for text that does not come from a file.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified: Option<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum FileContent {
    Text(TextFile),
    Binary { size: u64 },
    TooLarge { size: u64, limit: u64 },
}

pub fn resolve_encoding(label: &str) -> Result<&'static Encoding> {
    Encoding::for_label(label.trim().as_bytes())
        .ok_or_else(|| NgyError::InvalidInput(format!("Unknown encoding: {label}")))
}

fn is_utf16(enc: &'static Encoding) -> bool {
    enc == UTF_16LE || enc == UTF_16BE
}

/// Picks an encoding from a BOM, then UTF-8 validity, then statistical detection.
/// Returns the encoding and the length of the BOM to skip.
fn detect(bytes: &[u8]) -> (&'static Encoding, usize) {
    if let Some((enc, len)) = Encoding::for_bom(bytes) {
        return (enc, len);
    }
    if std::str::from_utf8(bytes).is_ok() {
        // ISO-2022-JP is 7-bit, so it is valid UTF-8; recognise its escape sequences.
        // Any non-ASCII byte rules it out, so UTF-8 text that merely mentions one stays UTF-8.
        let jp_escape = [&b"\x1b$B"[..], b"\x1b$@", b"\x1b(J", b"\x1b$(D"];
        if bytes.is_ascii()
            && jp_escape
                .iter()
                .any(|sig| bytes.windows(sig.len()).any(|w| w == *sig))
        {
            return (ISO_2022_JP, 0);
        }
        return (UTF_8, 0);
    }
    let mut detector = EncodingDetector::new(Iso2022JpDetection::Allow);
    detector.feed(bytes, true);
    (detector.guess(None, Utf8Detection::Deny), 0)
}

/// Decodes `bytes`. With `requested` the named encoding is used as given;
/// without it the encoding is detected.
pub fn decode(bytes: &[u8], requested: Option<&str>) -> Result<FileContent> {
    let size = bytes.len() as u64;
    if size > MAX_TEXT_BYTES {
        return Ok(FileContent::TooLarge {
            size,
            limit: MAX_TEXT_BYTES,
        });
    }
    let (enc, bom_len, detected) = match requested {
        Some(label) => {
            let enc = resolve_encoding(label)?;
            let bom_len = match Encoding::for_bom(bytes) {
                Some((bom_enc, len)) if bom_enc == enc => len,
                _ => 0,
            };
            (enc, bom_len, false)
        }
        None => {
            let (enc, bom_len) = detect(bytes);
            (enc, bom_len, true)
        }
    };
    let head = &bytes[..bytes.len().min(BINARY_SCAN_BYTES)];
    if !is_utf16(enc) && head.contains(&0) {
        return Ok(FileContent::Binary { size });
    }
    let (text, lossy) = enc.decode_without_bom_handling(&bytes[bom_len..]);
    Ok(FileContent::Text(TextFile {
        text: text.into_owned(),
        encoding: enc.name().to_string(),
        bom: bom_len > 0,
        detected,
        lossy,
        size,
        modified: None,
    }))
}

/// Encodes `text` for writing. Fails instead of silently replacing characters
/// the target encoding cannot represent.
pub fn encode(text: &str, encoding: &str, bom: bool) -> Result<Vec<u8>> {
    let enc = resolve_encoding(encoding)?;
    let mut out = Vec::with_capacity(text.len() + 3);
    if enc == UTF_8 {
        if bom {
            out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
        }
        out.extend_from_slice(text.as_bytes());
    } else if is_utf16(enc) {
        let little = enc == UTF_16LE;
        let unit = |u: u16| {
            if little {
                u.to_le_bytes()
            } else {
                u.to_be_bytes()
            }
        };
        if bom {
            out.extend_from_slice(&unit(0xFEFF));
        }
        for u in text.encode_utf16() {
            out.extend_from_slice(&unit(u));
        }
    } else {
        // encoding_rs can only produce UTF-8 for the "replacement" encoding.
        if enc.output_encoding() != enc {
            return Err(NgyError::Unsupported(format!(
                "Saving as {} is not supported. Pick another encoding.",
                enc.name()
            )));
        }
        let (bytes, _, had_errors) = enc.encode(text);
        if had_errors {
            return Err(NgyError::InvalidInput(format!(
                "The text has characters that {} cannot represent. Pick another encoding such as UTF-8.",
                enc.name()
            )));
        }
        out.extend_from_slice(&bytes);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(c: FileContent) -> TextFile {
        match c {
            FileContent::Text(t) => t,
            other => panic!("expected text, got {other:?}"),
        }
    }

    #[test]
    fn every_listed_encoding_resolves_to_its_own_name() {
        for e in ENCODINGS {
            assert_eq!(resolve_encoding(e.name).unwrap().name(), e.name);
        }
    }

    #[test]
    fn utf8_ascii_and_multibyte() {
        let t = text(decode("héllo 日本".as_bytes(), None).unwrap());
        assert_eq!(t.text, "héllo 日本");
        assert_eq!(t.encoding, "UTF-8");
        assert!(t.detected && !t.bom && !t.lossy);
    }

    #[test]
    fn utf8_bom_is_stripped_and_remembered() {
        let t = text(decode(b"\xEF\xBB\xBFabc", None).unwrap());
        assert_eq!(t.text, "abc");
        assert!(t.bom);
        assert_eq!(
            encode(&t.text, &t.encoding, t.bom).unwrap(),
            b"\xEF\xBB\xBFabc"
        );
    }

    #[test]
    fn utf16_with_bom_round_trips() {
        let bytes = encode("日本a", "UTF-16LE", true).unwrap();
        assert_eq!(&bytes[..2], &[0xFF, 0xFE]);
        let t = text(decode(&bytes, None).unwrap());
        assert_eq!(
            (t.text.as_str(), t.encoding.as_str(), t.bom),
            ("日本a", "UTF-16LE", true)
        );
        let be = encode("a", "UTF-16BE", false).unwrap();
        assert_eq!(be, vec![0x00, 0x61]);
    }

    #[test]
    fn shift_jis_and_euc_jp_round_trip_when_requested() {
        for name in ["Shift_JIS", "EUC-JP"] {
            let bytes = encode("日本語のテキスト", name, false).unwrap();
            let t = text(decode(&bytes, Some(name)).unwrap());
            assert_eq!(t.text, "日本語のテキスト", "{name}");
            assert!(!t.detected && !t.lossy);
        }
    }

    #[test]
    fn detects_shift_jis_without_a_hint() {
        let sample = "これは日本語で書かれた文章です。ファイルの文字コードを自動判定します。";
        let bytes = encode(sample, "Shift_JIS", false).unwrap();
        let t = text(decode(&bytes, None).unwrap());
        assert_eq!(t.encoding, "Shift_JIS");
        assert_eq!(t.text, sample);
    }

    #[test]
    fn iso_2022_jp_is_detected_and_round_trips() {
        let bytes = b"\x1b$BF|K\\\x1b(B";
        let t = text(decode(bytes, None).unwrap());
        assert_eq!(t.encoding, "ISO-2022-JP");
        assert_eq!(t.text, "日本");
        assert_eq!(encode("日本", "ISO-2022-JP", false).unwrap(), bytes);
    }

    #[test]
    fn utf8_text_that_contains_an_iso_2022_jp_escape_stays_utf8() {
        let t = text(decode("日本 \u{1b}$B literal".as_bytes(), None).unwrap());
        assert_eq!(t.encoding, "UTF-8");
        assert!(!t.lossy);
    }

    #[test]
    fn invalid_bytes_are_reported_as_lossy() {
        let t = text(decode(b"ab\xFFcd", Some("UTF-8")).unwrap());
        assert!(t.lossy);
    }

    #[test]
    fn unmappable_characters_fail_instead_of_being_replaced() {
        let err = encode("emoji 😀", "Shift_JIS", false).unwrap_err();
        assert!(matches!(err, NgyError::InvalidInput(_)));
    }

    #[test]
    fn nul_bytes_mean_binary_unless_utf16() {
        assert_eq!(
            decode(b"ab\0cd", None).unwrap(),
            FileContent::Binary { size: 5 }
        );
        let t = text(decode(b"a\0b\0", Some("UTF-16LE")).unwrap());
        assert_eq!(t.text, "ab");
    }

    #[test]
    fn oversized_input_is_not_decoded() {
        let big = vec![b'a'; MAX_TEXT_BYTES as usize + 1];
        assert!(matches!(
            decode(&big, None).unwrap(),
            FileContent::TooLarge { .. }
        ));
    }

    #[test]
    fn unknown_encoding_is_rejected() {
        assert!(matches!(
            decode(b"a", Some("nope-1")),
            Err(NgyError::InvalidInput(_))
        ));
    }
}
