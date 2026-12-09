import { create } from "zustand";

interface Selected {
  path: string;
  /** Changes on every click, so clicking the open file again still reveals it. */
  seq: number;
}

interface SelectionState {
  byRoot: Record<string, Selected | undefined>;
  open: (root: string, path: string) => void;
  clear: (root: string) => void;
}

let seq = 0;

/** The file chosen in the explorer, per repo root. */
export const useSelection = create<SelectionState>((set) => ({
  byRoot: {},
  open: (root, path) => set((s) => ({ byRoot: { ...s.byRoot, [root]: { path, seq: ++seq } } })),
  clear: (root) => set((s) => ({ byRoot: { ...s.byRoot, [root]: undefined } })),
}));
