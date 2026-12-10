import { toast } from "@/shared/lib";
import { errorMessage } from "@/shared/api";
import { onSessionExit, onSessionOutput, sessionKill, sessionSpawn } from "../api/pty";
import { createTerminal, disposeTerminal, forgetEnded, getTerminal, writeOutput } from "../lib/terminals";
import type { SessionKind } from "./kinds";
import { useSessions } from "./store";

/** Exits that arrived before their session was added: the shell can die right after spawn. */
const earlyExits = new Map<number, number | null>();
/** Only a session being added can claim an early exit, so a short memory is enough. */
const MAX_EARLY_EXITS = 64;

function applyExit(id: number, code: number | null) {
  const text = code === null || code === 0 ? "exited" : `exited with code ${code}`;
  getTerminal(id)?.term.write(`\r\n\x1b[90m[process ${text}]\x1b[0m\r\n`);
  useSessions.getState().patch(id, { status: "exited", exitCode: code });
}

/** Bumped when a repo's sessions are closed, so a spawn still in flight can tell it was overtaken. */
const generations = new Map<string, number>();

/** Starts a shell in `repoPath`, or an agent inside one, and makes it the repo's active session. */
export async function startSession(repoId: string, repoPath: string, kind: SessionKind = "shell"): Promise<number | null> {
  const generation = generations.get(repoId) ?? 0;
  try {
    // Listen first: the shell prints and may exit right after it is spawned.
    await initSessionEvents();
    const id = await sessionSpawn(repoPath, 80, 24, kind === "shell" ? null : kind);
    if ((generations.get(repoId) ?? 0) !== generation) {
      // The repo was closed while the shell was starting: nobody is left to own it.
      void sessionKill(id).catch(() => {});
      disposeTerminal(id);
      return null;
    }
    createTerminal(id);
    const state = useSessions.getState();
    const seq = Math.max(0, ...state.sessions.filter((s) => s.repoId === repoId).map((s) => s.seq)) + 1;
    state.add({ id, repoId, seq, kind, title: null, status: "running", exitCode: null, unread: false });
    if (earlyExits.has(id)) {
      applyExit(id, earlyExits.get(id) ?? null);
      earlyExits.delete(id);
    }
    return id;
  } catch (e) {
    toast.error(`Could not start a terminal: ${errorMessage(e)}`);
    return null;
  }
}

export function closeSession(id: number) {
  earlyExits.delete(id);
  void sessionKill(id).catch(() => {});
  disposeTerminal(id);
  useSessions.getState().remove(id);
}

export function closeRepoSessions(repoId: string) {
  generations.set(repoId, (generations.get(repoId) ?? 0) + 1);
  useSessions.getState().clearAutoStarted(repoId);
  for (const s of useSessions.getState().sessions) {
    if (s.repoId === repoId) closeSession(s.id);
  }
}

let listening: Promise<unknown> | null = null;

/**
 * Wires backend session events to the terminals and the session list. Safe to
 * call twice. A failed setup is not kept, so the next call tries again.
 */
export function initSessionEvents(): Promise<unknown> {
  listening ??= Promise.all([
    onSessionOutput(({ id, data }) => {
      writeOutput(id, data);
      const { sessions, visibleIds, patch } = useSessions.getState();
      const s = sessions.find((x) => x.id === id);
      // Unread means the output is not on screen, even when it is the repo's active session.
      if (s && !visibleIds.includes(id) && !s.unread) patch(id, { unread: true });
    }),
    onSessionExit(({ id, code }) => {
      // A session closed in the UI reports its exit after it was removed: nothing to do.
      if (forgetEnded(id)) return;
      if (useSessions.getState().sessions.some((s) => s.id === id)) {
        applyExit(id, code);
        return;
      }
      earlyExits.set(id, code);
      if (earlyExits.size > MAX_EARLY_EXITS) earlyExits.delete(earlyExits.keys().next().value!);
    }),
  ]).catch((e: unknown) => {
    listening = null;
    throw e;
  });
  return listening;
}
