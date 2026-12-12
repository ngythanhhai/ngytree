import { create } from "zustand";
import { moveItem } from "@/shared/lib";
import { isAtOrUnder, movedPath } from "./paths";

interface Selected {
  /** The file on screen in this repo's file row, if any. */
  path: string | undefined;
  /** Every open file of the repo, in tab order. */
  open: string[];
  /** Changes on every open, so opening the file already shown still reveals it. 0: only tabs added in the background. */
  seq: number;
  /** Where the last open asked the editor to put the cursor (a search hit); absent for a plain open. */
  reveal?: Reveal;
}

/** A place in a file, 1-based. */
export interface Reveal {
  line: number;
  column: number;
}

interface SelectionState {
  byRoot: Record<string, Selected | undefined>;
  /** Opens `path` as a tab (at the end, if it is new) and shows it, with the cursor at `reveal` when given. */
  open: (root: string, path: string, reveal?: Reveal) => void;
  /**
   * Adds `path` as a tab without asking to show it: the file on screen, and the view, stay as they are.
   * With no file open yet it becomes the current tab, with a `seq` of 0 (see `Selected.seq`).
   */
  add: (root: string, path: string) => void;
  /** Closes a tab. The neighbour to its right, else to its left, is shown instead. */
  close: (root: string, path: string) => void;
  clear: (root: string) => void;
  /** Moves tab `path` just before tab `target`, or just after it with `after`. */
  move: (root: string, path: string, target: string, after: boolean) => void;
  /** Follows a rename on disk: tabs of `from`, or of files inside the folder `from`, now point under `to`. In every repo. */
  renamed: (from: string, to: string) => void;
  /** Closes the tabs of `path`, or of files inside the folder `path`, in every repo. */
  removed: (path: string) => void;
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
  open: (root, path, reveal) =>
    set((s) => {
      const prev = s.byRoot[root];
      const open = prev?.open.includes(path) ? prev.open : [...(prev?.open ?? []), path];
      return { byRoot: { ...s.byRoot, [root]: { path, open, seq: ++seq, reveal } } };
    }),
  add: (root, path) =>
    set((s) => {
      const prev = s.byRoot[root];
      if (prev?.open.includes(path)) return s;
      const next: Selected = prev
        ? { ...prev, open: [...prev.open, path], path: prev.path ?? path }
        : { path, open: [path], seq: 0 };
      return { byRoot: { ...s.byRoot, [root]: next } };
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
  renamed: (from, to) =>
    set((s) => {
      let changed = false;
      const byRoot = { ...s.byRoot };
      for (const [root, prev] of Object.entries(s.byRoot)) {
        if (!prev || !prev.open.some((p) => isAtOrUnder(p, from))) continue;
        changed = true;
        byRoot[root] = {
          ...prev,
          // A tab already at the new path (its file was gone on disk) merges with the moved one.
          open: [...new Set(prev.open.map((p) => movedPath(p, from, to)))],
          path: prev.path === undefined ? undefined : movedPath(prev.path, from, to),
        };
      }
      return changed ? { byRoot } : s;
    }),
  removed: (path) =>
    set((s) => {
      let changed = false;
      const byRoot = { ...s.byRoot };
      for (const [root, prev] of Object.entries(s.byRoot)) {
        if (!prev || !prev.open.some((p) => isAtOrUnder(p, path))) continue;
        changed = true;
        const open = prev.open.filter((p) => !isAtOrUnder(p, path));
        let shown = prev.path;
        if (shown !== undefined && isAtOrUnder(shown, path)) {
          // The nearest tab that stays: to the right first, then to the left.
          const at = prev.open.indexOf(shown);
          shown = prev.open.slice(at + 1).find((p) => !isAtOrUnder(p, path)) ?? prev.open.slice(0, at).reverse().find((p) => !isAtOrUnder(p, path));
        }
        byRoot[root] = { ...prev, open, path: shown };
      }
      return changed ? { byRoot } : s;
    }),
}));
