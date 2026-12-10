import { invoke } from "@tauri-apps/api/core";

export type NgyErrorKind =
  | "not_found"
  | "already_exists"
  | "invalid_input"
  | "outside_root"
  | "unsupported"
  | "io"
  | "git"
  | "session"
  /** The file changed on disk since it was read. */
  | "conflict";

/** The error shape every backend command rejects with. */
export interface NgyError {
  kind: NgyErrorKind;
  message: string;
}

export function isNgyError(e: unknown): e is NgyError {
  return (
    typeof e === "object" &&
    e !== null &&
    "kind" in e &&
    "message" in e &&
    typeof (e as NgyError).message === "string"
  );
}

export function errorMessage(e: unknown): string {
  if (isNgyError(e)) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

/** Calls a backend command. Arguments use camelCase; Tauri maps them to snake_case. */
export function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  return invoke<T>(command, args);
}
