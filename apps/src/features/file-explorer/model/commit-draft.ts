import { create } from "zustand";

/**
 * The Changes view's state by repo root, kept while the view is closed: the
 * commit message being written (also after a failed commit), and whether a
 * git action is running, so a second one cannot start on the same index.
 */
export const useCommitDrafts = create<{
  drafts: Record<string, string | undefined>;
  busy: Record<string, boolean | undefined>;
  set: (root: string, message: string) => void;
  setBusy: (root: string, busy: boolean) => void;
}>((set) => ({
  drafts: {},
  busy: {},
  set: (root, message) => set((s) => ({ drafts: { ...s.drafts, [root]: message } })),
  setBusy: (root, busy) => set((s) => ({ busy: { ...s.busy, [root]: busy } })),
}));
