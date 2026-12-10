import { useEffect } from "react";
import { create } from "zustand";
import { errorMessage, isNgyError, logOnce } from "@/shared/api";
import { chatLinks, chatRead } from "../api/chat";
import type { ChatEntry, ChatLink, ChatRef } from "./types";

export type TranscriptState =
  | { status: "loading" }
  /** `size` is null until the transcript file exists. */
  | { status: "ready"; size: number | null; title: string; entries: ChatEntry[] }
  /** Could not be read or understood: the conversation is not shown. The log says why. */
  | { status: "hidden" };

interface ChatState {
  /** The conversation running in each terminal session, by session id. */
  links: Record<number, ChatRef | undefined>;
  transcripts: Record<string, TranscriptState | undefined>;
}

export const useChats = create<ChatState>(() => ({ links: {}, transcripts: {} }));

export const chatKey = (chat: ChatRef) => `${chat.provider}:${chat.id}`;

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

export function applyLinks(list: ChatLink[]) {
  const next: ChatState["links"] = {};
  for (const l of list) next[l.session] = l.chat;
  if (!sameLinks(useChats.getState().links, next)) useChats.setState({ links: next });
}

const inflight = new Set<string>();

/** Loads a transcript, or only checks it when its size is already known. */
export async function refreshTranscript(chat: ChatRef): Promise<void> {
  const key = chatKey(chat);
  const current = useChats.getState().transcripts[key];
  if (inflight.has(key) || current?.status === "hidden") return;
  inflight.add(key);
  if (!current) setTranscript(key, { status: "loading" });
  try {
    const knownSize = current?.status === "ready" ? current.size : null;
    const next = await chatRead(chat.cwd, chat.id, knownSize);
    if (next) setTranscript(key, { status: "ready", size: next.size, title: next.title, entries: next.entries });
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

const LINK_POLL_MS = 3000;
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
          if (!stopped) applyLinks(links);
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

/** The transcript of `chat`, kept fresh while the caller is mounted. */
export function useTranscript(chat: ChatRef | null): TranscriptState | undefined {
  const key = chat ? chatKey(chat) : null;
  const state = useChats((s) => (key ? s.transcripts[key] : undefined));
  const provider = chat?.provider;
  const id = chat?.id;
  const cwd = chat?.cwd;
  useEffect(() => {
    if (!provider || !id || cwd === undefined) return;
    const ref: ChatRef = { provider, id, cwd };
    void refreshTranscript(ref);
    const timer = setInterval(() => {
      if (!document.hidden) void refreshTranscript(ref);
    }, TRANSCRIPT_POLL_MS);
    return () => clearInterval(timer);
  }, [provider, id, cwd]);
  return state;
}

/** True once a conversation turned out unreadable. */
export const useChatHidden = (chat: ChatRef | null | undefined) =>
  useChats((s) => (chat ? s.transcripts[chatKey(chat)]?.status === "hidden" : false));
