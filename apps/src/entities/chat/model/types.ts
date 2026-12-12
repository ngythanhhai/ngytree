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
  /** Where in the repo it ran when not at the root: a subfolder, or a worktree name then a subfolder. */
  place?: string;
  /** It ran in another worktree of the repo. */
  worktree: boolean;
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
  /** Id of the tool call; a subagent names the call that started it. */
  toolUseId?: string;
  /** RFC 3339 time. */
  at?: string;
}

export interface ChatTranscript {
  /** Bytes read so far, up to the last whole line. Pass it back as `knownSize`. */
  size: number;
  title: string;
  /** How many entries the caller already has: `entries` comes after them. 0 for the whole conversation. */
  from: number;
  entries: ChatEntry[];
}

export type AgentState = "running" | "done";

/** A subagent a conversation started, such as with Claude Code's Agent tool. */
export interface AgentSummary {
  id: string;
  /** Such as "general-purpose" or "Explore". */
  agentType: string;
  description: string;
  /** The tool call in the parent's transcript that started it. */
  toolUseId?: string;
  state: AgentState;
  /** 1 for an agent the chat started, 2 for one a subagent started, and so on. */
  depth: number;
  /** The subagent that started this one, for depth 2 and below. The list puts it right before its children. */
  parentId?: string;
  /** RFC 3339 time of its first message. */
  startedAt?: string;
  /** Last write to its transcript, in milliseconds since the Unix epoch. */
  updatedAt: number;
}

/** A terminal session and the conversation running in it. */
export interface ChatLink {
  session: number;
  chat: ChatRef;
  /** Commands the agent has running. Absent from an older backend. */
  tasks?: BackgroundTask[];
}

/** A command a chat's agent is running, such as `python s.py` started in the background. */
export interface BackgroundTask {
  pid: number;
  /** The command line as `ps` shows it. */
  command: string;
  /** Seconds since it started, when the backend looked. */
  elapsedSecs: number;
}
