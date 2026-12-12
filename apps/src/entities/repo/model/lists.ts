import { create } from "zustand";
import { errorMessage } from "@/shared/api";
import { gitBranches, githubIssues, githubPulls } from "../api/lists";
import type { Branch, Issue, Listing, PullRequest } from "./types";

/** The lists the Git view shows. */
export interface ListData {
  branches: Branch[];
  pulls: Listing<PullRequest>;
  issues: Listing<Issue>;
}
export type ListKind = keyof ListData;

export interface Slot<T> {
  /** The last answer; kept while the next one loads, so the list does not blink away. */
  data?: T;
  /** Why the last try failed (the command itself, not GitHub being unavailable). */
  error?: string;
  loading: boolean;
  /** When `data` arrived, in ms. */
  at: number;
}

export type RepoLists = { [K in ListKind]: Slot<ListData[K]> };

const empty = (): RepoLists => ({
  branches: { loading: false, at: 0 },
  pulls: { loading: false, at: 0 },
  issues: { loading: false, at: 0 },
});

/** How long pull requests and issues stay as they are before opening the view loads them again. */
export const STALE_MS = 60_000;

/** Bumped when a repo is forgotten, so an answer that arrives after that is not stored. */
const epochs = new Map<string, number>();
/** Lists whose reload was asked for (forced) while they were loading: loaded once more when that load ends. */
const rerun = new Set<string>();

const fetchers: { [K in ListKind]: (root: string) => Promise<ListData[K]> } = {
  branches: gitBranches,
  pulls: githubPulls,
  issues: githubIssues,
};

interface ListsState {
  byRoot: Record<string, RepoLists | undefined>;
}

export const useLists = create<ListsState>(() => ({ byRoot: {} }));

function patch<K extends ListKind>(root: string, kind: K, change: Partial<Slot<ListData[K]>>) {
  useLists.setState((s) => {
    const lists = s.byRoot[root] ?? empty();
    return { byRoot: { ...s.byRoot, [root]: { ...lists, [kind]: { ...lists[kind], ...change } } } };
  });
}

/**
 * Loads one list of the repo at `root`. A list that is loading is not asked for again, except that a
 * `force` made meanwhile (the data it is reading may already be out of date) loads it once more when
 * this one ends; one loaded less than `STALE_MS` ago is left alone unless `force`. Never throws: a
 * failure lands in `error`, next to the last answer.
 */
export async function loadList(root: string, kind: ListKind, force = false): Promise<void> {
  const key = `${root}\0${kind}`;
  const slot = useLists.getState().byRoot[root]?.[kind];
  if (slot?.loading) {
    if (force) rerun.add(key);
    return;
  }
  if (!force && slot?.data !== undefined && Date.now() - slot.at < STALE_MS) return;
  const epoch = epochs.get(root) ?? 0;
  patch(root, kind, { loading: true, error: undefined });
  try {
    const data = await fetchers[kind](root);
    if ((epochs.get(root) ?? 0) !== epoch) return;
    patch(root, kind, { data, loading: false, at: Date.now() } as Partial<Slot<ListData[typeof kind]>>);
  } catch (e) {
    if ((epochs.get(root) ?? 0) !== epoch) return;
    patch(root, kind, { error: errorMessage(e), loading: false });
  }
  if (rerun.delete(key)) await loadList(root, kind, true);
}

/** Forgets what was loaded for a repo that was closed, and drops answers still on their way. */
export function forgetLists(root: string): void {
  epochs.set(root, (epochs.get(root) ?? 0) + 1);
  for (const kind of ["branches", "pulls", "issues"]) rerun.delete(`${root}\0${kind}`);
  useLists.setState((s) => {
    const { [root]: _gone, ...rest } = s.byRoot;
    return { byRoot: rest };
  });
}

export const useRepoLists = (root: string): RepoLists | undefined => useLists((s) => s.byRoot[root]);
