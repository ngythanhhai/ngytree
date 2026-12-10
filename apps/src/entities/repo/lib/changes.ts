import type { ChangeKind, GitEntry } from "../model/types";

export interface Badge {
  letter: string;
  /** Tailwind text color class. */
  tone: string;
  label: string;
}

const BADGES: Record<ChangeKind, Badge> = {
  modified: { letter: "M", tone: "text-modified", label: "Modified" },
  added: { letter: "A", tone: "text-added", label: "Added" },
  deleted: { letter: "D", tone: "text-deleted", label: "Deleted" },
  renamed: { letter: "R", tone: "text-renamed", label: "Renamed" },
  untracked: { letter: "U", tone: "text-added", label: "Untracked" },
  conflicted: { letter: "!", tone: "text-conflict", label: "Conflict" },
};

export const badgeFor = (kind: ChangeKind): Badge => BADGES[kind];

/** One side of a changed file, as the Changes view lists it. */
export interface ChangeRow {
  entry: GitEntry;
  /** The change on this side. */
  kind: ChangeKind;
}

/**
 * Splits status entries into what is staged and what is not. A file changed
 * in both the index and the working tree is listed in both.
 */
export function groupChanges(entries: readonly GitEntry[]): { staged: ChangeRow[]; unstaged: ChangeRow[] } {
  const staged: ChangeRow[] = [];
  const unstaged: ChangeRow[] = [];
  for (const entry of entries) {
    if (entry.index) staged.push({ entry, kind: entry.index });
    if (entry.worktree) unstaged.push({ entry, kind: entry.worktree });
  }
  return { staged, unstaged };
}

/** The paths to unstage for `rows`: a staged rename also gives back its old path. */
export const unstagePaths = (rows: readonly ChangeRow[]) =>
  rows.flatMap(({ entry }) => (entry.original ? [entry.path, entry.original] : [entry.path]));
