import { create } from "zustand";

/** The entry copied in a repo's file tree, waiting to be pasted. */
export interface CopiedEntry {
  path: string;
  isDir: boolean;
}

interface CopiedState {
  byRoot: Record<string, CopiedEntry | undefined>;
  set: (root: string, entry: CopiedEntry) => void;
  clear: (root: string) => void;
}

/** What each repo's file tree has copied. Kept apart from the system clipboard, which holds text. */
export const useCopied = create<CopiedState>((set) => ({
  byRoot: {},
  set: (root, entry) => set((s) => ({ byRoot: { ...s.byRoot, [root]: entry } })),
  clear: (root) => set((s) => ({ byRoot: { ...s.byRoot, [root]: undefined } })),
}));
