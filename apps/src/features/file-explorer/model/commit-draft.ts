import { create } from "zustand";

/** Commit messages being written, by repo root. Kept while the Changes view is closed, and after a failed commit. */
export const useCommitDrafts = create<{
  drafts: Record<string, string | undefined>;
  set: (root: string, message: string) => void;
}>((set) => ({
  drafts: {},
  set: (root, message) => set((s) => ({ drafts: { ...s.drafts, [root]: message } })),
}));
