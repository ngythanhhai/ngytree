import { create } from "zustand";
import { persist } from "zustand/middleware";
import { basename, hueFor } from "@/shared/lib";
import type { Repo } from "./types";

/** How many closed folders the Get Started screen offers. */
export const RECENT_LIMIT = 8;

/** `path` first, then the rest without it, cut to the limit. */
export function remember(recent: string[], path: string): string[] {
  return [path, ...recent.filter((p) => p !== path)].slice(0, RECENT_LIMIT);
}

interface ReposState {
  repos: Repo[];
  activeId: string | null;
  /** Folders opened before, newest first (open ones included). Offered on the Get Started screen. */
  recent: string[];
  /** Adds the folder (or just selects it when already open). */
  add: (path: string) => void;
  remove: (id: string) => void;
  /** Drops a folder from the recent list. */
  forget: (path: string) => void;
  setActive: (id: string) => void;
}

export const useRepos = create<ReposState>()(
  persist(
    (set, get) => ({
      repos: [],
      activeId: null,
      recent: [],
      add: (path) => {
        const clean = path.length > 1 ? path.replace(/[\\/]+$/, "") : path;
        if (get().repos.some((r) => r.id === clean)) {
          set((s) => ({ activeId: clean, recent: remember(s.recent, clean) }));
          return;
        }
        const repo: Repo = { id: clean, path: clean, name: basename(clean), hue: hueFor(clean) };
        set((s) => ({ repos: [...s.repos, repo], activeId: repo.id, recent: remember(s.recent, clean) }));
      },
      remove: (id) =>
        set((s) => {
          const index = s.repos.findIndex((r) => r.id === id);
          // Closing what is not open (a second close of the same tab) must not list it as recent.
          if (index < 0) return s;
          const repos = s.repos.filter((r) => r.id !== id);
          const activeId =
            s.activeId !== id ? s.activeId : (repos[Math.min(index, repos.length - 1)]?.id ?? null);
          // A repo opened before this list existed is still worth finding again once it is closed.
          return { repos, activeId, recent: remember(s.recent, id) };
        }),
      forget: (path) => set((s) => ({ recent: s.recent.filter((p) => p !== path) })),
      setActive: (id) => set({ activeId: id }),
    }),
    { name: "ngytree.repos", version: 1 },
  ),
);

export function useActiveRepo(): Repo | null {
  return useRepos((s) => s.repos.find((r) => r.id === s.activeId) ?? null);
}
