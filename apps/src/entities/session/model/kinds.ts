/** What a session runs: a plain shell, or a coding agent started inside one. */
export type SessionKind = "shell" | "claude" | "codex" | "agy";

export interface KindInfo {
  kind: SessionKind;
  /** Shown in the "+" menu. */
  label: string;
  /** Default tab name, followed by a number. */
  short: string;
}

export const SESSION_KINDS: readonly KindInfo[] = [
  { kind: "shell", label: "Terminal", short: "Terminal" },
  { kind: "claude", label: "Claude Code", short: "Claude" },
  { kind: "codex", label: "Codex", short: "Codex" },
  { kind: "agy", label: "Antigravity", short: "Agy" },
];

export const kindInfo = (kind: SessionKind | undefined): KindInfo =>
  SESSION_KINDS.find((k) => k.kind === kind) ?? SESSION_KINDS[0];
