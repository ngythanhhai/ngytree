//! Core logic for NgyTree. Keep this crate free of Tauri so it can be tested with `cargo test`.

pub mod chat;
pub mod encoding;
pub mod fs;
pub mod git;
pub mod github;
pub mod logfile;
pub mod media;
pub mod search;
pub mod session;

pub use ngytree_shared::{NgyError, Result};
