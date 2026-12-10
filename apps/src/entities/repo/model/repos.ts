import { create } from "zustand";
import { persist } from "zustand/middleware";
import { basename, hueFor } from "@/shared/lib";
import type { Repo } from "./types";

interface ReposState {
  repos: Repo[];
  activeId: string | null;
  /** Adds the folder (or just selects it when already open). */
  add: (path: string) => void;
  remove: (id: string) => void;
  setActive: (id: string) => void;
}

export const useRepos = create<ReposState>()(
  persist(
    (set, get) => ({
      repos: [],
      activeId: null,
      add: (path) => {
        const clean = path.length > 1 ? path.replace(/[\\/]+$/, "") : path;
        if (get().repos.some((r) => r.id === clean)) {
          set({ activeId: clean });
          return;
        }
        const repo: Repo = { id: clean, path: clean, name: basename(clean), hue: hueFor(clean) };
        set((s) => ({ repos: [...s.repos, repo], activeId: repo.id }));
      },
      remove: (id) =>
        set((s) => {
          const index = s.repos.findIndex((r) => r.id === id);
          const repos = s.repos.filter((r) => r.id !== id);
          const activeId =
            s.activeId !== id ? s.activeId : (repos[Math.min(index, repos.length - 1)]?.id ?? null);
          return { repos, activeId };
        }),
      setActive: (id) => set({ activeId: id }),
    }),
    { name: "ngytree.repos", version: 1 },
  ),
);

export function useActiveRepo(): Repo | null {
  return useRepos((s) => s.repos.find((r) => r.id === s.activeId) ?? null);
}
