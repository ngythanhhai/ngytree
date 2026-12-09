import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { call } from "@/shared/api";

export const sessionSpawn = (cwd: string, cols: number, rows: number) =>
  call<number>("session_spawn", { cwd, cols, rows });
export const sessionWrite = (id: number, data: string) => call<void>("session_write", { id, data });
export const sessionResize = (id: number, cols: number, rows: number) =>
  call<void>("session_resize", { id, cols, rows });
export const sessionKill = (id: number) => call<void>("session_kill", { id });

export interface OutputEvent {
  id: number;
  /** Base64 of the raw bytes. */
  data: string;
}

export interface ExitEvent {
  id: number;
  code: number | null;
}

export const onSessionOutput = (cb: (e: OutputEvent) => void): Promise<UnlistenFn> =>
  listen<OutputEvent>("session-output", (e) => cb(e.payload));

export const onSessionExit = (cb: (e: ExitEvent) => void): Promise<UnlistenFn> =>
  listen<ExitEvent>("session-exit", (e) => cb(e.payload));
