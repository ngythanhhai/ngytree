import { useCallback, useEffect, useRef, useState } from "react";
import {
  lastMove,
  moveEntry,
  recordMove,
  takeLastMove,
  unsavedFilesUnder,
  useDragTerminal,
} from "@/entities/file";
import { refreshGit, type Repo } from "@/entities/repo";
import { pasteIntoTerminal, useSessions } from "@/entities/session";
import { errorMessage } from "@/shared/api";
import { basename, dirname, pastePaths, toast } from "@/shared/lib";
import { destinationFor } from "../lib/move-target";
import { holdsOpenRepo, insideOtherRepo } from "./entry-guards";
import type { Tree } from "./useTree";

/** Pixels the pointer must travel before a press on a row becomes a drag. */
const DRAG_THRESHOLD = 5;
/** How long a closed folder under a drag waits before it opens. */
const OPEN_DELAY_MS = 600;

const IS_MAC = navigator.platform.toLowerCase().includes("mac");

interface Entry {
  path: string;
  name: string;
  isDir: boolean;
}

export interface Dragging {
  entry: Entry;
  x: number;
  y: number;
  /** The folder the entry would move into; null when released here it would not move. */
  dest: string | null;
  /** The terminal the entry is over: released here, its path is typed into it. */
  terminal: number | null;
}

/** Where a drag over `el` would end up, from the attributes the tree rows and terminal views carry. */
function targetAt(entry: Entry, root: string, x: number, y: number): Pick<Dragging, "dest" | "terminal"> {
  const el = document.elementFromPoint(x, y);
  const term = el?.closest<HTMLElement>("[data-terminal-id]");
  if (term) return { dest: null, terminal: Number(term.dataset.terminalId) };
  const tree = el?.closest<HTMLElement>("[data-tree-root]");
  if (!tree || tree.dataset.treeRoot !== root) return { dest: null, terminal: null };
  const row = el?.closest<HTMLElement>("[data-path]");
  const over = row ? { path: row.dataset.path!, isDir: row.dataset.dir === "1" } : null;
  return { dest: destinationFor(entry, over, root), terminal: null };
}

/**
 * Dragging entries of the file tree: onto a folder (or the empty part of the tree, the repo
 * root) to move them, onto a terminal to type their path into it. `⌘Z` takes the last move back.
 */
export function useEntryDrag(
  repo: Repo,
  tree: Tree,
  active: boolean,
  onRenamed: (from: string, to: string) => Promise<void>,
) {
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const root = repo.path;

  /** Moves `from` into `destDir`, with the open files, tree and git status following. Resolves whether it moved. */
  const moveInto = useCallback(
    async (from: string, destDir: string, undoing = false): Promise<boolean> => {
      const blocked = holdsOpenRepo(from) ?? insideOtherRepo(from, root) ?? insideOtherRepo(destDir, root);
      if (blocked) {
        toast.error(blocked);
        return false;
      }
      // A file by that name is gone on disk but still open with edits: the move would drop them.
      if (unsavedFilesUnder(`${destDir}/${basename(from)}`).length > 0) {
        toast.error(`${basename(from)} is open with unsaved changes in ${basename(destDir)}; save or close it first`);
        return false;
      }
      let to: string;
      try {
        to = await moveEntry(root, from, destDir);
      } catch (e) {
        toast.error(errorMessage(e));
        return false;
      }
      if (to === from) return false;
      tree.renamed(from, to);
      tree.open(destDir);
      await onRenamed(from, to);
      void refreshGit(root);
      if (undoing) toast.info(`Moved ${basename(to)} back to ${basename(dirname(to))}`);
      else {
        recordMove(root, { from, to });
        toast.info(`Moved ${basename(to)} to ${destDir === root ? repo.name : basename(destDir)}. ${IS_MAC ? "⌘Z" : "Ctrl+Z"} undoes it`);
      }
      return true;
    },
    [root, repo.name, tree, onRenamed],
  );

  // One move or undo at a time: a second `⌘Z` (or a key held down) must not run on a half-finished first.
  const busy = useRef(false);
  const undoMove = useCallback(async () => {
    const move = lastMove(root);
    if (!move || busy.current) return;
    busy.current = true;
    try {
      // The record stays unless the move went back, so a failure (a name in the way) can be retried.
      if (await moveInto(move.to, dirname(move.from), true)) takeLastMove(root);
    } finally {
      busy.current = false;
    }
  }, [root, moveInto]);

  // Keep the latest callbacks for the listeners a drag installs.
  const latest = useRef({ moveInto, undoMove });
  latest.current = { moveInto, undoMove };

  // ⌘Z takes the last move back, unless a text field, the editor or a terminal has the keys.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const mod = IS_MAC ? e.metaKey : e.ctrlKey;
      if (!mod || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z" || e.defaultPrevented) return;
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable='true'], .monaco-editor, .xterm")) return;
      if (!lastMove(root)) return;
      e.preventDefault();
      void latest.current.undoMove();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, root]);

  // Hovering a closed folder during a drag opens it, so a deep folder can be reached.
  const hoverDest = dragging?.dest ?? null;
  const { expanded, open } = tree;
  useEffect(() => {
    if (!hoverDest || hoverDest === root || expanded.has(hoverDest)) return;
    const timer = setTimeout(() => open(hoverDest), OPEN_DELAY_MS);
    return () => clearTimeout(timer);
  }, [hoverDest, root, expanded, open]);

  /** Ends the drag in progress, if any. */
  const cancelDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelDrag.current?.(), []);

  const start = useCallback(
    (e: React.PointerEvent, entry: Entry) => {
      if (e.button !== 0 || e.ctrlKey) return;
      const startX = e.clientX;
      const startY = e.clientY;
      let current: Dragging | null = null;

      const finish = () => {
        cancelDrag.current = null;
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
        window.removeEventListener("keydown", key, true);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        useDragTerminal.setState({ id: null });
        setDragging(null);
      };
      const cancel = () => finish();
      const key = (ev: KeyboardEvent) => {
        if (ev.key !== "Escape") return;
        ev.preventDefault();
        ev.stopPropagation();
        finish();
      };
      const move = (ev: PointerEvent) => {
        if (!current && Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
        if (!current) {
          document.body.style.cursor = "grabbing";
          document.body.style.userSelect = "none";
        }
        const target = targetAt(entry, root, ev.clientX, ev.clientY);
        current = { entry, x: ev.clientX, y: ev.clientY, ...target };
        useDragTerminal.setState({ id: target.terminal });
        setDragging(current);
      };
      const up = () => {
        const done = current;
        finish();
        if (!done) return;
        // The click that follows a release over the same row must not open it.
        const swallow = (ev: MouseEvent) => ev.stopPropagation();
        window.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", swallow, true), 0);
        if (done.terminal !== null) {
          useSessions.getState().setActive(repo.id, done.terminal);
          pasteIntoTerminal(done.terminal, pastePaths([entry.path]));
        } else if (done.dest !== null && !busy.current) {
          const dest = done.dest;
          busy.current = true;
          void latest.current.moveInto(entry.path, dest).finally(() => (busy.current = false));
        }
      };

      cancelDrag.current = finish;
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
      window.addEventListener("keydown", key, true);
    },
    [root, repo.id],
  );

  return { dragging, start, undoMove };
}
