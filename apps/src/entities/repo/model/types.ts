export interface Repo {
  /** The folder path doubles as the id. */
  id: string;
  path: string;
  name: string;
  /** Degrees. Gives the repo its own color across the UI. */
  hue: number;
}

export type ChangeKind = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflicted";

export interface GitEntry {
  /** Relative to the repo root, with "/" separators. */
  path: string;
  kind: ChangeKind;
  staged: boolean;
}

export interface GitStatus {
  is_repo: boolean;
  branch: string | null;
  detached: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  entries: GitEntry[];
}
