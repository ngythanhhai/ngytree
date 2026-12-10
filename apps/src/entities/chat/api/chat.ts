import { call } from "@/shared/api";
import type { ChatLink, ChatSummary, ChatTranscript } from "../model/types";

export const chatLinks = () => call<ChatLink[]>("chat_links");

export const chatList = (cwd: string) => call<ChatSummary[]>("chat_list", { cwd });

/** Resolves to `null` when the transcript is still `knownSize` bytes long. */
export const chatRead = (cwd: string, id: string, knownSize: number | null) =>
  call<ChatTranscript | null>("chat_read", { cwd, id, knownSize });
