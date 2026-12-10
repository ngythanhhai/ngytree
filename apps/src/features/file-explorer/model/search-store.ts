import { create } from "zustand";
import { searchText, type SearchOptions, type SearchResult } from "@/entities/file";
import { errorMessage } from "@/shared/api";

/** One repo's "Search in files": what is typed, and what the last search found. */
export interface RepoSearch {
  query: string;
  options: SearchOptions;
  status: "idle" | "searching" | "done" | "error";
  error?: string;
  result: SearchResult | null;
  /** The query and options that produced `result`, which the hits are highlighted with. */
  ran: { query: string; options: SearchOptions } | null;
}

const EMPTY: RepoSearch = {
  query: "",
  options: { case_sensitive: false, whole_word: false, regex: false },
  status: "idle",
  result: null,
  ran: null,
};

interface SearchState {
  byRoot: Record<string, RepoSearch | undefined>;
  patch: (root: string, change: Partial<RepoSearch>) => void;
  /** Searches `root` for what is typed. An older search still running is ignored when it ends. */
  run: (root: string) => Promise<void>;
}

const latest = new Map<string, number>();

export const useSearch = create<SearchState>((set, get) => ({
  byRoot: {},
  patch: (root, change) => set((s) => ({ byRoot: { ...s.byRoot, [root]: { ...(s.byRoot[root] ?? EMPTY), ...change } } })),
  run: async (root) => {
    const { query, options } = get().byRoot[root] ?? EMPTY;
    const id = (latest.get(root) ?? 0) + 1;
    latest.set(root, id);
    const { patch } = get();
    if (!query) {
      patch(root, { status: "idle", result: null, ran: null, error: undefined });
      return;
    }
    patch(root, { status: "searching", error: undefined });
    try {
      const result = await searchText(root, query, options);
      if (latest.get(root) !== id) return;
      patch(root, { status: "done", result, ran: { query, options } });
    } catch (e) {
      if (latest.get(root) !== id) return;
      // `ran` records what was tried, so the panel does not retry the same failing search by itself.
      patch(root, { status: "error", error: errorMessage(e), result: null, ran: { query, options } });
    }
  },
}));

/** What is typed differs from what the results (or the failure) shown belong to. */
export function isStale(s: RepoSearch): boolean {
  if (!s.query) return s.ran !== null;
  return !s.ran || s.ran.query !== s.query || JSON.stringify(s.ran.options) !== JSON.stringify(s.options);
}

export const searchOf = (root: string): RepoSearch => useSearch.getState().byRoot[root] ?? EMPTY;
export const emptySearch = EMPTY;
