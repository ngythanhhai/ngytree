//! A small file logger for the `log` facade.
//!
//! Lines go to `<dir>/ngytree.log`. When the file passes [`MAX_BYTES`] it is
//! renamed to `ngytree.1.log`, replacing the previous one, so the log never
//! takes more than about twice that on disk. A failure to write is dropped:
//! logging must never take the app down.

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub const FILE_NAME: &str = "ngytree.log";
const OLD_FILE_NAME: &str = "ngytree.1.log";
pub const MAX_BYTES: u64 = 2 * 1024 * 1024;

pub struct FileLogger {
    dir: PathBuf,
    max_bytes: u64,
    file: Mutex<Option<(File, u64)>>,
}

impl FileLogger {
    pub fn new(dir: PathBuf, max_bytes: u64) -> Self {
        Self {
            dir,
            max_bytes,
            file: Mutex::new(None),
        }
    }

    pub fn path(&self) -> PathBuf {
        self.dir.join(FILE_NAME)
    }

    fn open(&self) -> Option<(File, u64)> {
        fs::create_dir_all(&self.dir).ok()?;
        let file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.path())
            .ok()?;
        let len = file.metadata().map_or(0, |m| m.len());
        Some((file, len))
    }

    /// Appends one line, rotating first when the file is full.
    pub fn write_line(&self, line: &str) {
        let Ok(mut slot) = self.file.lock() else {
            return;
        };
        if slot.as_ref().is_some_and(|(_, len)| *len >= self.max_bytes) {
            *slot = None;
            let _ = fs::rename(self.path(), self.dir.join(OLD_FILE_NAME));
        }
        if slot.is_none() {
            *slot = self.open();
        }
        if let Some((file, len)) = slot.as_mut()
            && writeln!(file, "{line}").is_ok()
        {
            *len += line.len() as u64 + 1;
        }
    }
}

impl log::Log for FileLogger {
    fn enabled(&self, metadata: &log::Metadata) -> bool {
        // Our own code logs from info up; dependencies only from warn up.
        let limit = if metadata.target().starts_with("ngytree") {
            log::Level::Info
        } else {
            log::Level::Warn
        };
        metadata.level() <= limit
    }

    fn log(&self, record: &log::Record) {
        if self.enabled(record.metadata()) {
            self.write_line(&format!(
                "{} {:<5} {}: {}",
                utc_now(),
                record.level(),
                record.target(),
                record.args()
            ));
        }
    }

    fn flush(&self) {
        if let Ok(mut slot) = self.file.lock()
            && let Some((file, _)) = slot.as_mut()
        {
            let _ = file.flush();
        }
    }
}

/// Installs a [`FileLogger`] writing to `dir` and logs panics through it.
/// Returns the log file's path. Calling it twice keeps the first logger.
pub fn init(dir: &Path) -> PathBuf {
    let logger: &'static FileLogger =
        Box::leak(Box::new(FileLogger::new(dir.to_path_buf(), MAX_BYTES)));
    let path = logger.path();
    if log::set_logger(logger).is_ok() {
        log::set_max_level(log::LevelFilter::Info);
        let default_hook = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            // Release builds abort on panic, so this line is the only trace left.
            log::error!(target: "ngytree::panic", "{info}");
            log::logger().flush();
            default_hook(info);
        }));
    }
    path
}

/// The current time as `YYYY-MM-DDTHH:MM:SSZ`.
fn utc_now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    format_utc(secs)
}

fn format_utc(secs: u64) -> String {
    let days = secs / 86_400;
    let rem = secs % 86_400;
    let (y, m, d) = civil_from_days(days);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        rem / 60 % 60,
        rem % 60
    )
}

/// Days since 1970-01-01 to a calendar date (Howard Hinnant's algorithm).
fn civil_from_days(days: u64) -> (u64, u64, u64) {
    let z = days + 719_468;
    let era = z / 146_097;
    let doe = z % 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + u64::from(m <= 2);
    (y, m, d)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_utc_times() {
        assert_eq!(format_utc(0), "1970-01-01T00:00:00Z");
        assert_eq!(format_utc(951_782_400), "2000-02-29T00:00:00Z");
        assert_eq!(format_utc(1_796_866_223), "2026-12-10T01:30:23Z");
    }

    #[test]
    fn writes_lines_and_rotates_when_full() {
        let dir = tempfile::tempdir().unwrap();
        let logger = FileLogger::new(dir.path().join("logs"), 20);
        logger.write_line("first line here");
        logger.write_line("second line");
        logger.write_line("third");
        let current = fs::read_to_string(dir.path().join("logs").join(FILE_NAME)).unwrap();
        let old = fs::read_to_string(dir.path().join("logs").join(OLD_FILE_NAME)).unwrap();
        assert_eq!(old, "first line here\nsecond line\n");
        assert_eq!(current, "third\n");
    }

    #[test]
    fn filters_by_target_and_level() {
        use log::Log;
        let dir = tempfile::tempdir().unwrap();
        let logger = FileLogger::new(dir.path().to_path_buf(), MAX_BYTES);
        let meta = |target, level| log::Metadata::builder().target(target).level(level).build();
        assert!(logger.enabled(&meta("ngytree::chat", log::Level::Info)));
        assert!(!logger.enabled(&meta("ngytree::chat", log::Level::Debug)));
        assert!(!logger.enabled(&meta("tao", log::Level::Info)));
        assert!(logger.enabled(&meta("tao", log::Level::Warn)));
    }
}
