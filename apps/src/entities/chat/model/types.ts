/** Which agent wrote a conversation. Only Claude Code for now. */
export type Provider = "claude";

/** Points at one conversation. `cwd` is the folder the agent ran in. */
export interface ChatRef {
  provider: Provider;
  id: string;
  cwd: string;
}

export interface ChatSummary extends ChatRef {
  title: string;
  /** Last write, in milliseconds since the Unix epoch. */
  updatedAt: number;
}

export type EntryKind = "user" | "shell" | "assistant" | "tool";

export interface ChatEntry {
  id: string;
  kind: EntryKind;
  /** Markdown for user and assistant entries; a one-line summary for tools. */
  text: string;
  tool?: string;
  /** A shell command the entry ran. */
  command?: string;
  /** Tool input as pretty JSON, for tools without a command. */
  detail?: string;
  /** RFC 3339 time. */
  at?: string;
}

export interface ChatTranscript {
  size: number;
  title: string;
  entries: ChatEntry[];
}

/** A terminal session and the conversation running in it. */
export interface ChatLink {
  session: number;
  chat: ChatRef;
}
