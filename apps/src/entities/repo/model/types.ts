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

/** A local branch, for the Git view's list. */
export interface Branch {
  name: string;
  /** The branch HEAD is on. */
  current: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  /** It had an upstream, which is gone (deleted on the remote). */
  gone: boolean;
  /** When its latest commit was made, in seconds since the epoch. */
  committed: number;
  /** First line of its latest commit's message. */
  subject: string;
}

export interface PullRequest {
  number: number;
  title: string;
  author: string;
  draft: boolean;
  /** The branch the pull request is from. */
  branch: string;
  /** `APPROVED`, `CHANGES_REQUESTED` or `REVIEW_REQUIRED`; null when nobody was asked. */
  review: string | null;
  /** ISO 8601. */
  updated_at: string;
  url: string;
}

export interface IssueLabel {
  name: string;
  /** Hex without `#`. */
  color: string;
}

export interface Issue {
  number: number;
  title: string;
  author: string;
  labels: IssueLabel[];
  updated_at: string;
  url: string;
}

export type UnavailableReason = "no_gh" | "not_signed_in" | "no_remote" | "failed";

/** A GitHub list as the GitHub CLI could give it; `unavailable` says why not, for the view to explain. */
export type Listing<T> = { state: "ready"; items: T[] } | { state: "unavailable"; reason: UnavailableReason; message: string };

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
