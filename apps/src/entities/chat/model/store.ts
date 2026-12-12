import { useEffect } from "react";
import { create } from "zustand";
import { errorMessage, isNgyError, logOnce } from "@/shared/api";
import { chatAgents, chatLinks, chatRead, chatReadAgent, pathsMissing } from "../api/chat";
import { commandPath } from "../lib/command";
import { anyRunning } from "./agent-state";
import type { AgentSummary, ChatEntry, ChatLink, ChatRef } from "./types";

export type TranscriptState =
  | { status: "loading" }
  /** `size` is null until the transcript file exists. */
  | { status: "ready"; size: number | null; title: string; entries: ChatEntry[] }
  /** Could not be read or understood: the conversation is not shown. The log says why. */
  | { status: "hidden" };

/** A command running under a session's chat. `startedAt` is when it began, in milliseconds since the Unix epoch. */
export interface RunningTask {
  pid: number;
  command: string;
  startedAt: number;
}

/** A command that ran and has ended, by when the list noticed it. */
export interface FinishedTask extends RunningTask {
  endedAt: number;
}

interface ChatState {
  /** The conversation running in each terminal session, by session id. */
  links: Record<number, ChatRef | undefined>;
  /** The commands each session's chat is running, by session id. A session with none has no entry. */
  tasks: Record<number, RunningTask[] | undefined>;
  /** The longer commands of each session that have ended, newest first. Gone with the session's chat. */
  finished: Record<number, FinishedTask[] | undefined>;
  /** Paths of scripts the commands above were started from that no longer exist. */
  gone: Record<string, true | undefined>;
  /** Transcripts by `transcriptKey`: a chat's own, or one of its subagents'. */
  transcripts: Record<string, TranscriptState | undefined>;
  /** The subagents of each chat, by `chatKey`. */
  agents: Record<string, AgentSummary[] | undefined>;
}

export const useChats = create<ChatState>(() => ({ links: {}, tasks: {}, finished: {}, gone: {}, transcripts: {}, agents: {} }));

export const chatKey = (chat: ChatRef) => `${chat.provider}:${chat.id}`;
/** A chat's transcript, or with `agent` the transcript of one of its subagents. */
export const transcriptKey = (chat: ChatRef, agent?: string) => (agent ? `${chatKey(chat)}/agent:${agent}` : chatKey(chat));

function setTranscript(key: string, state: TranscriptState) {
  useChats.setState((s) => ({ transcripts: { ...s.transcripts, [key]: state } }));
}

function sameLinks(a: ChatState["links"], b: ChatState["links"]): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => {
    const x = a[Number(k)];
    const y = b[Number(k)];
    return !!x && !!y && x.provider === y.provider && x.id === y.id && x.cwd === y.cwd;
  });
}

function sameTasks(a: ChatState["tasks"], b: ChatState["tasks"]): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => {
    const x = a[Number(k)];
    const y = b[Number(k)];
    return !!x && !!y && x.length === y.length && x.every((t, i) => t.pid === y[i].pid && t.command === y[i].command);
  });
}

/** A command that ran for less than this is not kept once it ends: most are `git status`-sized. */
const MIN_FINISHED_MS = 5000;
const MAX_FINISHED = 5;
/** Polls come this far apart; a longer gap means the window was hidden and nothing was watching. */
const LINK_POLL_MS = 3000;
let lastApply = 0;

const sameTask = (a: RunningTask, b: RunningTask) => a.pid === b.pid && a.command === b.command;

export function applyLinks(list: ChatLink[]) {
  const next: ChatState["links"] = {};
  const tasks: ChatState["tasks"] = {};
  const finished: ChatState["finished"] = {};
  const before = useChats.getState();
  const now = Date.now();
  const gap = now - lastApply;
  const seenAt = lastApply;
  lastApply = now;
  // It was running at the last poll and gone at this one: it ended somewhere in between.
  // After a long gap (the window was hidden) nothing says when, so it counts only up to
  // when it was last seen running: "at least this long", never a time it did not run.
  const endedAt = gap >= 0 && gap <= 2 * LINK_POLL_MS ? now - gap / 2 : seenAt;
  for (const l of list) {
    next[l.session] = l.chat;
    if (!l.tasks?.length) continue;
    // A command seen before keeps its start, so the list does not change on every poll.
    tasks[l.session] = l.tasks.map(
      (t) =>
        before.tasks[l.session]?.find((p) => p.pid === t.pid && p.command === t.command) ?? {
          pid: t.pid,
          command: t.command,
          startedAt: now - t.elapsedSecs * 1000,
        },
    );
  }
  for (const session of Object.keys(next).map(Number)) {
    // Another chat now runs in the session: what the old one ran is not carried over.
    if (before.links[session]?.id !== next[session]?.id) continue;
    const running = tasks[session] ?? [];
    const ended = (before.tasks[session] ?? [])
      .filter((p) => !running.some((t) => sameTask(p, t)) && endedAt - p.startedAt >= MIN_FINISHED_MS)
      .map((p) => ({ ...p, endedAt }));
    const kept = [...ended, ...(before.finished[session] ?? [])].slice(0, MAX_FINISHED);
    if (kept.length) finished[session] = kept;
  }
  if (!sameLinks(before.links, next)) useChats.setState({ links: next });
  if (!sameTasks(before.tasks, tasks)) useChats.setState({ tasks });
  if (!sameFinished(before.finished, finished)) useChats.setState({ finished });
}

function sameFinished(a: ChatState["finished"], b: ChatState["finished"]): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => {
    const x = a[Number(k)];
    const y = b[Number(k)];
    return !!x && !!y && x.length === y.length && x.every((t, i) => t === y[i]);
  });
}

let goneRun = 0;

/** Asks which scripts the listed commands were started from no longer exist. */
export async function refreshGone(): Promise<void> {
  // An answer that arrives after a newer question was asked is out of date.
  const run = ++goneRun;
  const s = useChats.getState();
  const paths = new Set<string>();
  for (const list of [...Object.values(s.tasks), ...Object.values(s.finished)]) {
    for (const t of list ?? []) {
      const p = commandPath(t.command);
      if (p) paths.add(p);
    }
  }
  let next: ChatState["gone"] = {};
  if (paths.size) {
    try {
      for (const p of await pathsMissing([...paths])) next[p] = true;
      if (run !== goneRun) return;
    } catch (e) {
      logOnce("warn", `Could not check whether scripts still exist: ${errorMessage(e)}`);
      return;
    }
  }
  const have = useChats.getState().gone;
  const same = Object.keys(have).length === Object.keys(next).length && Object.keys(next).every((k) => have[k]);
  if (!same) useChats.setState({ gone: next });
}

const inflight = new Set<string>();

/** Loads a transcript, or only checks it when its size is already known. */
export async function refreshTranscript(chat: ChatRef, agent?: string): Promise<void> {
  const key = transcriptKey(chat, agent);
  const current = useChats.getState().transcripts[key];
  if (inflight.has(key) || current?.status === "hidden") return;
  inflight.add(key);
  if (!current) setTranscript(key, { status: "loading" });
  try {
    const read = (knownSize: number | null) =>
      agent ? chatReadAgent(chat.cwd, chat.id, agent, knownSize) : chatRead(chat.cwd, chat.id, knownSize);
    const have = current?.status === "ready" ? current : null;
    let next = await read(have?.size ?? null);
    // Only the entries added since come back; if they do not line up with what is here, read it all.
    if (next && next.from > 0 && (!have || have.entries.length < next.from)) next = await read(null);
    if (next) {
      const entries = next.from > 0 && have ? [...have.entries.slice(0, next.from), ...next.entries] : next.entries;
      setTranscript(key, { status: "ready", size: next.size, title: next.title, entries });
    }
  } catch (e) {
    if (isNgyError(e) && e.kind === "not_found") {
      // The agent writes the file with its first message; until then there is nothing to show.
      if (current?.status !== "ready") setTranscript(key, { status: "ready", size: null, title: "", entries: [] });
    } else {
      logOnce("warn", `Hiding chat ${key} in ${chat.cwd}: ${errorMessage(e)}`);
      setTranscript(key, { status: "hidden" });
    }
  } finally {
    inflight.delete(key);
  }
}

const TRANSCRIPT_POLL_MS = 2500;

/** Keeps the session-to-conversation links fresh while `enabled` and the window is visible. */
export function useChatLinkPolling(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const tick = () => {
      if (document.hidden) return;
      chatLinks()
        .then((links) => {
          if (stopped) return;
          applyLinks(links);
          void refreshGone();
        })
        .catch((e) => logOnce("warn", `Could not look up chats in sessions: ${errorMessage(e)}`));
    };
    tick();
    const timer = setInterval(tick, LINK_POLL_MS);
    window.addEventListener("focus", tick);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [enabled]);
}

/** The transcript of `chat`, or of its subagent `agent`, kept fresh while the caller is mounted. */
export function useTranscript(chat: ChatRef | null, agent?: string): TranscriptState | undefined {
  const key = chat ? transcriptKey(chat, agent) : null;
  const state = useChats((s) => (key ? s.transcripts[key] : undefined));
  const provider = chat?.provider;
  const id = chat?.id;
  const cwd = chat?.cwd;
  useEffect(() => {
    if (!provider || !id || cwd === undefined) return;
    const ref: ChatRef = { provider, id, cwd };
    void refreshTranscript(ref, agent);
    const timer = setInterval(() => {
      if (!document.hidden) void refreshTranscript(ref, agent);
    }, TRANSCRIPT_POLL_MS);
    return () => clearInterval(timer);
  }, [provider, id, cwd, agent]);
  return state;
}

/** Subagent list polling: often while one runs, slower while none does (a new one can still start). */
const AGENTS_POLL_MS = 2500;
const AGENTS_IDLE_POLL_MS = 10_000;
const agentsInflight = new Set<string>();

/** Reloads the subagent list of `chat`. Keeps the old list when nothing changed, so nothing re-renders. */
export async function refreshAgents(chat: ChatRef): Promise<void> {
  const key = chatKey(chat);
  if (agentsInflight.has(key)) return;
  agentsInflight.add(key);
  try {
    const next = await chatAgents(chat.cwd, chat.id);
    const current = useChats.getState().agents[key];
    if (!current || JSON.stringify(current) !== JSON.stringify(next)) {
      useChats.setState((s) => ({ agents: { ...s.agents, [key]: next } }));
    }
  } catch (e) {
    logOnce("warn", `Could not list the agents of chat ${key}: ${errorMessage(e)}`);
  } finally {
    agentsInflight.delete(key);
  }
}

/** The subagents `chat` started, kept fresh while the caller is mounted. */
export function useAgents(chat: ChatRef | null): AgentSummary[] | undefined {
  const key = chat ? chatKey(chat) : null;
  const agents = useChats((s) => (key ? s.agents[key] : undefined));
  const provider = chat?.provider;
  const id = chat?.id;
  const cwd = chat?.cwd;
  const every = anyRunning(agents) ? AGENTS_POLL_MS : AGENTS_IDLE_POLL_MS;
  useEffect(() => {
    if (!provider || !id || cwd === undefined) return;
    const ref: ChatRef = { provider, id, cwd };
    void refreshAgents(ref);
    const timer = setInterval(() => {
      if (!document.hidden) void refreshAgents(ref);
    }, every);
    return () => clearInterval(timer);
  }, [provider, id, cwd, every]);
  return agents;
}

/** True once a conversation turned out unreadable. */
export const useChatHidden = (chat: ChatRef | null | undefined) =>
  useChats((s) => (chat ? s.transcripts[chatKey(chat)]?.status === "hidden" : false));
