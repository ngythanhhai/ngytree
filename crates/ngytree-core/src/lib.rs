//! Core logic for ngytree. Keep this crate free of Tauri so it can be tested with `cargo test`.

pub mod encoding;
pub mod fs;
pub mod git;
pub mod session;

pub use ngytree_shared::{NgyError, Result};
