import { call } from "@/shared/api";
import type { AgentSummary, ChatLink, ChatSummary, ChatTranscript } from "../model/types";

export const chatLinks = () => call<ChatLink[]>("chat_links");

/** Which of `paths` no longer exist. */
export const pathsMissing = (paths: string[]) => call<string[]>("paths_missing", { paths });

/** Past chats of the repo at `root`, its subfolders and other worktrees included. */
export const chatList = (root: string) => call<ChatSummary[]>("chat_list", { root });

/**
 * A transcript; `null` when it is still `knownSize` bytes long. Given a size
 * it sent before, the result holds only the entries added since (see `from`).
 */
export const chatRead = (cwd: string, id: string, knownSize: number | null) =>
  call<ChatTranscript | null>("chat_read", { cwd, id, knownSize });

/** The subagents chat `id` started, oldest first. */
export const chatAgents = (cwd: string, id: string) => call<AgentSummary[]>("chat_agents", { cwd, id });

/** A subagent's transcript; `null` when it is still `knownSize` bytes long. */
export const chatReadAgent = (cwd: string, id: string, agent: string, knownSize: number | null) =>
  call<ChatTranscript | null>("chat_read_agent", { cwd, id, agent, knownSize });
