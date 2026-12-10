import { call } from "./invoke";

export type LogLevel = "info" | "warn" | "error";

/** Appends a line to the app log file. Never throws: logging must not break the UI. */
export function logWrite(level: LogLevel, message: string): void {
  try {
    void call<void>("log_write", { level, message }).catch(() => {});
  } catch {
    // No backend, such as in unit tests.
  }
}

const logged = new Set<string>();

/** Logs a message once per app run, for problems that come back on every poll. */
export function logOnce(level: LogLevel, message: string): void {
  if (logged.has(message)) return;
  if (logged.size >= 500) logged.clear();
  logged.add(message);
  logWrite(level, message);
}
