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
  /** The staged change (index column); null when nothing is staged. */
  index: ChangeKind | null;
  /** The change not staged yet (working tree column), untracked and conflicted files included. */
  worktree: ChangeKind | null;
  /** The path before a staged rename or copy. */
  original: string | null;
}

export interface GitStatus {
  is_repo: boolean;
  branch: string | null;
  detached: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  entries: GitEntry[];
  /** Staged changes outside the opened folder (a folder inside a repo): a commit takes them too. */
  staged_elsewhere: number;
}
