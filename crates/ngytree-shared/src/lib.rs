//! Types and utilities shared across NgyTree crates.

use serde::Serialize;
use std::fmt;

/// Error returned by every backend operation. Serialized as
/// `{ "kind": "...", "message": "..." }` so the frontend can branch on `kind`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", content = "message", rename_all = "snake_case")]
pub enum NgyError {
    NotFound(String),
    AlreadyExists(String),
    InvalidInput(String),
    /// A path resolved outside the repo root it was requested for.
    OutsideRoot(String),
    Unsupported(String),
    Io(String),
    Git(String),
    Session(String),
    /// The file changed on disk since the caller read it.
    Conflict(String),
}

impl NgyError {
    pub fn message(&self) -> &str {
        match self {
            Self::NotFound(m)
            | Self::AlreadyExists(m)
            | Self::InvalidInput(m)
            | Self::OutsideRoot(m)
            | Self::Unsupported(m)
            | Self::Io(m)
            | Self::Git(m)
            | Self::Session(m)
            | Self::Conflict(m) => m,
        }
    }

    /// Maps an I/O error to the closest variant, naming the path involved.
    pub fn from_io(path: &std::path::Path, err: &std::io::Error) -> Self {
        let msg = format!("{}: {err}", path.display());
        match err.kind() {
            std::io::ErrorKind::NotFound => Self::NotFound(msg),
            std::io::ErrorKind::AlreadyExists => Self::AlreadyExists(msg),
            _ => Self::Io(msg),
        }
    }
}

impl fmt::Display for NgyError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.message())
    }
}

impl std::error::Error for NgyError {}

pub type Result<T> = std::result::Result<T, NgyError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_with_kind_and_message() {
        let json = serde_json::to_string(&NgyError::NotFound("x".into())).unwrap();
        assert_eq!(json, r#"{"kind":"not_found","message":"x"}"#);
    }
}
