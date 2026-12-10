import { useEffect } from "react";
import { create } from "zustand";
import { errorMessage } from "@/shared/api";
import { gitStatus } from "../api/git";
import type { GitStatus } from "./types";

export const NOT_A_REPO: GitStatus = {
  is_repo: false,
  branch: null,
  detached: false,
  upstream: null,
  ahead: 0,
  behind: 0,
  entries: [],
  staged_elsewhere: 0,
};

interface GitState {
  status: Record<string, GitStatus | undefined>;
  /** The last git failure per root, such as git not being installed. */
  errors: Record<string, string | undefined>;
}

export const useGit = create<GitState>(() => ({ status: {}, errors: {} }));

const inflight = new Set<string>();
const queued = new Set<string>();

/**
 * Reloads git status for `root`. A call made while a run is in flight is not lost:
 * it triggers one more run when the current one ends, so a save always gets fresh status.
 */
export async function refreshGit(root: string): Promise<void> {
  if (inflight.has(root)) {
    queued.add(root);
    return;
  }
  inflight.add(root);
  try {
    const next = await gitStatus(root);
    const { status, errors } = useGit.getState();
    // Polling mostly finds nothing new: keep the old object so nothing re-renders.
    if (errors[root] === undefined && status[root] && JSON.stringify(status[root]) === JSON.stringify(next)) return;
    useGit.setState((s) => ({
      status: { ...s.status, [root]: next },
      errors: { ...s.errors, [root]: undefined },
    }));
  } catch (e) {
    // A failed poll must not wipe what was known: keep the last status and show the error.
    // With nothing known yet, the folder counts as not a repo.
    useGit.setState((s) => ({
      status: { ...s.status, [root]: s.status[root] ?? NOT_A_REPO },
      errors: { ...s.errors, [root]: errorMessage(e) },
    }));
  } finally {
    inflight.delete(root);
    if (queued.delete(root)) void refreshGit(root);
  }
}

const POLL_MS = 4000;

/** Keeps git status of `root` fresh while the window is visible. */
export function useGitPolling(root: string | null): void {
  useEffect(() => {
    if (!root) return;
    void refreshGit(root);
    const tick = () => {
      if (!document.hidden) void refreshGit(root);
    };
    const timer = setInterval(tick, POLL_MS);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [root]);
}

export function useGitStatus(root: string | null): GitStatus | undefined {
  return useGit((s) => (root ? s.status[root] : undefined));
}
