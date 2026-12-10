import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createEntry, isAtOrUnder, listDir, movedPath, type DirEntry, type EntryKind } from "@/entities/file";
import { errorMessage } from "@/shared/api";
import { dirname, toast } from "@/shared/lib";

export interface Row {
  entry: DirEntry;
  depth: number;
}

export interface Creating {
  parent: string;
  kind: EntryKind;
}

/** Lazy file tree state for one repo: what is loaded, what is open, and the inline "new file" row. */
export function useTree(root: string, active: boolean) {
  const [children, setChildren] = useState<Record<string, DirEntry[]>>({});
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set([root]));
  const [rootError, setRootError] = useState<string | null>(null);
  const [creating, setCreating] = useState<Creating | null>(null);
  /** The entry whose name is being edited in place. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;

  const load = useCallback(
    async (dir: string) => {
      try {
        const list = await listDir(root, dir);
        setChildren((c) => ({ ...c, [dir]: list }));
        if (dir === root) setRootError(null);
      } catch (e) {
        if (dir === root) setRootError(errorMessage(e));
        else {
          // The folder vanished or became unreadable: close it instead of showing a stale list.
          setExpanded((prev) => {
            const next = new Set(prev);
            next.delete(dir);
            return next;
          });
          toast.error(`Could not read ${dir}: ${errorMessage(e)}`);
        }
      }
    },
    [root],
  );

  // Load the root when the repo first becomes visible. When it shows again later
  // (another repo was active, or the sidebar was hidden), reload what is open.
  const rootLoaded = useRef(false);
  useEffect(() => {
    if (!active) return;
    if (!rootLoaded.current) {
      rootLoaded.current = true;
      void load(root);
    } else {
      expandedRef.current.forEach((dir) => void load(dir));
    }
  }, [active, root, load]);

  // Pick up changes made outside the app when the window regains focus.
  useEffect(() => {
    if (!active) return;
    const reloadOpen = () => expandedRef.current.forEach((dir) => void load(dir));
    window.addEventListener("focus", reloadOpen);
    return () => window.removeEventListener("focus", reloadOpen);
  }, [active, load]);

  const open = useCallback(
    (dir: string) => {
      setExpanded((prev) => (prev.has(dir) ? prev : new Set(prev).add(dir)));
      void load(dir);
    },
    [load],
  );

  const toggle = useCallback(
    (dir: string) => {
      if (expandedRef.current.has(dir)) {
        setExpanded((prev) => {
          const next = new Set(prev);
          next.delete(dir);
          return next;
        });
      } else {
        open(dir);
      }
    },
    [open],
  );

  const refresh = useCallback(() => {
    expandedRef.current.forEach((dir) => void load(dir));
  }, [load]);

  const collapseAll = useCallback(() => setExpanded(new Set([root])), [root]);

  const startCreate = useCallback(
    (parent: string, kind: EntryKind) => {
      if (parent !== root) open(parent);
      setCreating({ parent, kind });
    },
    [root, open],
  );

  /** Creates the entry and reveals it. Throws the backend error so the input can show it. */
  const submitCreate = useCallback(
    async (name: string): Promise<string> => {
      if (!creating) throw new Error("Nothing to create");
      const created = await createEntry(root, creating.parent, name, creating.kind);
      setCreating(null);
      // Open every folder on the way to the new entry, including itself when it is a folder.
      let dir = creating.kind === "dir" ? created : dirname(created);
      const chain: string[] = [];
      while (dir.length > creating.parent.length) {
        chain.push(dir);
        dir = dirname(dir);
      }
      open(creating.parent);
      chain.reverse().forEach(open);
      return created;
    },
    [creating, root, open],
  );

  /** Follows a rename: open folders keep their place under the new name. */
  const renamed = useCallback(
    (from: string, to: string) => {
      const next = new Set([...expandedRef.current].map((p) => movedPath(p, from, to)));
      expandedRef.current = next;
      setExpanded(next);
      setChildren((c) => Object.fromEntries(Object.entries(c).filter(([dir]) => !isAtOrUnder(dir, from))));
      void load(dirname(from));
      next.forEach((dir) => isAtOrUnder(dir, to) && void load(dir));
    },
    [load],
  );

  /** Follows a delete: the entry and what was open inside it go away. */
  const removed = useCallback(
    (path: string) => {
      setExpanded((prev) => new Set([...prev].filter((p) => !isAtOrUnder(p, path))));
      setChildren((c) => Object.fromEntries(Object.entries(c).filter(([dir]) => !isAtOrUnder(dir, path))));
      void load(dirname(path));
    },
    [load],
  );

  const rows = useMemo(() => {
    const out: Row[] = [];
    const walk = (dir: string, depth: number) => {
      for (const entry of children[dir] ?? []) {
        out.push({ entry, depth });
        if (entry.is_dir && expanded.has(entry.path)) walk(entry.path, depth + 1);
      }
    };
    walk(root, 0);
    return out;
  }, [children, expanded, root]);

  return {
    rows,
    expanded,
    loaded: root in children,
    rootError,
    creating,
    cancelCreate: () => setCreating(null),
    renaming,
    startRename: (path: string) => {
      setCreating(null);
      setRenaming(path);
    },
    cancelRename: () => setRenaming(null),
    renamed,
    removed,
    open,
    toggle,
    refresh,
    collapseAll,
    startCreate,
    submitCreate,
    children,
  };
}

export type Tree = ReturnType<typeof useTree>;
