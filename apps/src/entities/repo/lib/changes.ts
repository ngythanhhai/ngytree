import type { ChangeKind } from "../model/types";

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
