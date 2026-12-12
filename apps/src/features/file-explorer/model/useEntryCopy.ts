import { useCallback, useEffect, useRef } from "react";
import { copyEntry, useCopied } from "@/entities/file";
import { refreshGit, type Repo } from "@/entities/repo";
import { errorMessage, isNgyError } from "@/shared/api";
import { basename, dirname, IS_MAC, toast } from "@/shared/lib";
import { pasteTarget } from "../lib/paste-target";
import type { Tree } from "./useTree";

export interface Picked {
  path: string;
  isDir: boolean;
  /** The copy a paste just made, picked for the user to see, rather than an entry they clicked. */
  fresh?: boolean;
}

const MODIFIER_KEYS = new Set(["Meta", "Control", "Shift", "Alt", "AltGraph", "CapsLock"]);

/**
 * Copy, paste and duplicate for the file tree. `onDone` gets the new entry so the tree can pick it.
 * Copying remembers the entry; pasting copies it into the picked folder (see `pasteTarget`).
 *
 * ⌘C and ⌘V (Ctrl elsewhere) belong to the tree while it has the keyboard. Opening a file moves
 * the keyboard into the editor, so they also belong to the tree until something is clicked or
 * typed in the editor: click a file, ⌘C, ⌘V duplicates it instead of copying a line of its text.
 * A text field always keeps them.
 */
export function useEntryCopy(repo: Repo, tree: Tree, active: boolean, picked: Picked | null, onDone: (created: Picked) => void) {
  const root = repo.path;
  const set = useCopied((s) => s.set);
  // One copy at a time: a key held down must not paste a dozen times.
  const busy = useRef(false);

  const run = useCallback(
    async (entry: Picked, destDir: string) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const to = await copyEntry(root, entry.path, destDir);
        tree.open(destDir);
        onDone({ path: to, isDir: entry.isDir, fresh: true });
        void refreshGit(root);
        toast.info(`Pasted ${basename(to)}`);
      } catch (e) {
        // What was copied is gone (deleted, renamed or moved since): forget it, so Paste is not offered for nothing.
        if (isNgyError(e) && e.kind === "not_found" && useCopied.getState().byRoot[root]?.path === entry.path) {
          useCopied.getState().clear(root);
        }
        toast.error(errorMessage(e));
      } finally {
        busy.current = false;
      }
    },
    [root, tree, onDone],
  );

  const copy = useCallback(
    (entry: Picked) => {
      set(root, entry);
      toast.info(`Copied ${basename(entry.path)}`);
    },
    [root, set],
  );

  const paste = useCallback(
    async (target: Picked | null) => {
      const copied = useCopied.getState().byRoot[root];
      if (copied) await run(copied, pasteTarget(copied, target, root));
    },
    [root, run],
  );

  /** A copy of the entry in its own folder, named "name copy". */
  const duplicate = useCallback((entry: Picked) => run(entry, dirname(entry.path)), [run]);

  const latest = useRef({ picked, copy, paste });
  latest.current = { picked, copy, paste };

  useEffect(() => {
    if (!active) return;
    const inThisTree = (target: EventTarget | null) =>
      (target as HTMLElement | null)?.closest?.("[data-tree-root]")?.getAttribute("data-tree-root") === root;
    // The last click was in this tree, and nothing was clicked or typed in the editor since.
    let armed = false;
    const onPointer = (e: PointerEvent) => {
      // The tree's context menu is drawn outside the tree: using it does not hand the keys to the editor.
      if ((e.target as HTMLElement | null)?.closest?.('[data-slot="context-menu-content"]')) return;
      armed = inThisTree(e.target);
    };
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditor = !!target?.closest?.(".monaco-editor");
      const key = e.key.toLowerCase();
      const mod = IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (!mod || e.shiftKey || e.altKey || (key !== "c" && key !== "v")) {
        // Typing in the editor, or a shortcut of its own, ends the tree's claim on the keys.
        if (inEditor && !MODIFIER_KEYS.has(e.key)) armed = false;
        return;
      }
      if (e.defaultPrevented) return;
      const mine = inThisTree(target) ? !target?.closest("input, textarea, [contenteditable='true']") : inEditor && armed;
      if (!mine) return;
      const { picked: current, copy: doCopy, paste: doPaste } = latest.current;
      if (key === "c") {
        if (!current) return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) doCopy(current);
      } else {
        // Nothing copied in the tree: the paste is plain text for the editor.
        if (!useCopied.getState().byRoot[root]) return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) void doPaste(current);
      }
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [active, root]);

  return { copy, paste, duplicate };
}
