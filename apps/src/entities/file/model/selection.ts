import { create } from "zustand";
import { moveItem } from "@/shared/lib";

interface Selected {
  /** The file on screen in this repo's file row, if any. */
  path: string | undefined;
  /** Every open file of the repo, in tab order. */
  open: string[];
  /** Changes on every open, so opening the file already shown still reveals it. */
  seq: number;
}

interface SelectionState {
  byRoot: Record<string, Selected | undefined>;
  /** Opens `path` as a tab (at the end, if it is new) and shows it. */
  open: (root: string, path: string) => void;
  /** Closes a tab. The neighbour to its right, else to its left, is shown instead. */
  close: (root: string, path: string) => void;
  clear: (root: string) => void;
  /** Moves tab `path` just before tab `target`, or just after it with `after`. */
  move: (root: string, path: string, target: string, after: boolean) => void;
}

let seq = 0;

/** The neighbour that takes over when `path` closes: right first, then left. */
export function nextAfterClose(open: string[], path: string): string | undefined {
  const index = open.indexOf(path);
  if (index < 0) return undefined;
  return open[index + 1] ?? open[index - 1];
}

/** Open files per repo root, and which one is shown. */
export const useSelection = create<SelectionState>((set) => ({
  byRoot: {},
  open: (root, path) =>
    set((s) => {
      const prev = s.byRoot[root];
      const open = prev?.open.includes(path) ? prev.open : [...(prev?.open ?? []), path];
      return { byRoot: { ...s.byRoot, [root]: { path, open, seq: ++seq } } };
    }),
  close: (root, path) =>
    set((s) => {
      const prev = s.byRoot[root];
      if (!prev?.open.includes(path)) return s;
      const open = prev.open.filter((p) => p !== path);
      const shown = prev.path === path ? nextAfterClose(prev.open, path) : prev.path;
      return { byRoot: { ...s.byRoot, [root]: { path: shown, open, seq: prev.seq } } };
    }),
  clear: (root) => set((s) => ({ byRoot: { ...s.byRoot, [root]: undefined } })),
  move: (root, path, target, after) =>
    set((s) => {
      const prev = s.byRoot[root];
      if (!prev) return s;
      return { byRoot: { ...s.byRoot, [root]: { ...prev, open: moveItem(prev.open, path, target, after) } } };
    }),
}));
