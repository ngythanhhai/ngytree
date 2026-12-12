import { memo, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRightIcon, FolderIcon, FolderOpenIcon } from "lucide-react";
import { deleteEntry, isAtOrUnder, renameEntry, unsavedFilesUnder, useCopied, useSelection, type EntryKind } from "@/entities/file";
import { badgeFor, refreshGit, type GitEntry, type Repo } from "@/entities/repo";
import { errorMessage, revealInFileManager } from "@/shared/api";
import { basename, cn, dirname, IS_MAC, relativeTo, toast } from "@/shared/lib";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/shared/ui/alert-dialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/shared/ui/context-menu";
import { FileTypeIcon } from "@/entities/file";
import { holdsOpenRepo } from "../model/entry-guards";
import { useEntryCopy, type Picked } from "../model/useEntryCopy";
import { useEntryDrag } from "../model/useEntryDrag";
import type { Tree } from "../model/useTree";
import { CreateRow } from "./CreateRow";

interface RowProps {
  name: string;
  path: string;
  isDir: boolean;
  /** Git ignores it, or the system keeps it there: shown faded. */
  faded: boolean;
  depth: number;
  open: boolean;
  selected: boolean;
  change: GitEntry | undefined;
  hasChanges: boolean;
  /** A dragged entry would move into this folder if released now. */
  dropTarget: boolean;
  onActivate: (path: string, isDir: boolean) => void;
  onDragStart: (e: React.PointerEvent, entry: { path: string; name: string; isDir: boolean }) => void;
}

const TreeRow = memo(function TreeRow({
  name,
  path,
  isDir,
  faded,
  depth,
  open,
  selected,
  change,
  hasChanges,
  dropTarget,
  onActivate,
  onDragStart,
}: RowProps) {
  const badge = change ? badgeFor(change.kind) : null;
  return (
    <div className="px-1.5 [content-visibility:auto] [contain-intrinsic-size:auto_24px]">
      <div
        role="treeitem"
        aria-expanded={isDir ? open : undefined}
        aria-selected={selected}
        data-path={path}
        data-dir={isDir ? "1" : "0"}
        title={path}
        onClick={() => onActivate(path, isDir)}
        onPointerDown={(e) => onDragStart(e, { path, name, isDir })}
        className={cn(
          "flex h-6 cursor-default items-center gap-1.5 rounded-sm pr-2 text-[0.78125rem]",
          selected ? "bg-accent text-foreground" : "hover:bg-accent/50",
          dropTarget && "bg-primary/15 ring-1 ring-primary/50 ring-inset",
          change?.kind === "deleted" && "line-through",
          faded && "opacity-50",
        )}
        style={{ paddingLeft: 6 + depth * 12 }}
      >
        {isDir ? (
          <>
            <ChevronRightIcon className={cn("size-3.5 shrink-0 text-dim transition-transform", open && "rotate-90")} />
            {open ? (
              <FolderOpenIcon className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
            )}
          </>
        ) : (
          <>
            <span className="size-3.5 shrink-0" />
            <FileTypeIcon name={name} className="size-3.5 shrink-0 text-dim" />
          </>
        )}
        <span className={cn("min-w-0 flex-1 truncate", badge ? badge.tone : "text-foreground/90")}>{name}</span>
        {badge && (
          <span className={cn("shrink-0 font-mono text-[0.6875rem]", badge.tone)} title={badge.label}>
            {badge.letter}
          </span>
        )}
        {!badge && isDir && hasChanges && <span className="size-1.5 shrink-0 rounded-full bg-modified" title="Contains changes" />}
      </div>
    </div>
  );
});

/** What the rest of the app does when an entry is renamed or deleted on disk: move or close its open files. */
export interface EntryChanges {
  onRenamed: (from: string, to: string) => Promise<void>;
  onDeleted: (path: string) => void;
}

export function FileTree({
  repo,
  tree,
  changes,
  changedDirs,
  active,
  entryChanges,
}: {
  repo: Repo;
  tree: Tree;
  changes: ReadonlyMap<string, GitEntry>;
  changedDirs: ReadonlySet<string>;
  active: boolean;
  entryChanges: EntryChanges;
}) {
  const selectedPath = useSelection((s) => s.byRoot[repo.path]?.path);
  const openFile = useSelection((s) => s.open);
  /** The entry last clicked: the one ⌘C copies and a paste goes beside or into. Follows the open file. */
  const [picked, setPicked] = useState<Picked | null>(null);
  useEffect(() => {
    if (selectedPath) setPicked({ path: selectedPath, isDir: false });
  }, [selectedPath]);
  const [menuTarget, setMenuTarget] = useState<{ path: string; isDir: boolean } | null>(null);
  /** The entry the delete dialog asks about, with its open files that have unsaved edits. */
  const [deleting, setDeleting] = useState<{ path: string; isDir: boolean; unsaved: string[] } | null>(null);
  const { dragging, start: startDrag } = useEntryDrag(repo, tree, active, entryChanges.onRenamed);
  const entryCopy = useEntryCopy(repo, tree, active, picked, setPicked);
  const hasCopied = useCopied((s) => s.byRoot[repo.path] !== undefined);
  const dropDest = dragging?.dest ?? null;

  /** Renames the entry being edited. Throws the backend error so the input can show it. */
  const submitRename = async (name: string) => {
    const from = tree.renaming;
    if (!from) return;
    const blocked = holdsOpenRepo(from);
    if (blocked) throw new Error(blocked);
    const target = `${dirname(from)}/${name.trim()}`;
    // The file there is gone on disk but still open with edits: the rename would drop them.
    if (target !== from && unsavedFilesUnder(target).length > 0) {
      throw new Error(`${basename(target)} is open with unsaved changes; save or close it first`);
    }
    const to = await renameEntry(repo.path, from, name);
    tree.cancelRename();
    tree.renamed(from, to);
    setPicked((p) => (p?.path === from ? { ...p, path: to } : p));
    await entryChanges.onRenamed(from, to);
    refreshGit(repo.path);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    const { path } = deleting;
    setDeleting(null);
    const blocked = holdsOpenRepo(path);
    if (blocked) {
      toast.error(blocked);
      return;
    }
    try {
      await deleteEntry(repo.path, path);
    } catch (e) {
      toast.error(errorMessage(e));
      return;
    }
    tree.removed(path);
    setPicked((p) => (p && isAtOrUnder(p.path, path) ? null : p));
    entryChanges.onDeleted(path);
    refreshGit(repo.path);
  };

  const onActivate = (path: string, isDir: boolean) => {
    setPicked({ path, isDir });
    if (isDir) tree.toggle(path);
    else openFile(repo.path, path);
  };

  const createParent = () => {
    if (!menuTarget) return repo.path;
    return menuTarget.isDir ? menuTarget.path : dirname(menuTarget.path);
  };
  const target = menuTarget?.path ?? repo.path;

  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast.info("Copied"),
      () => toast.error("Could not copy to the clipboard"),
    );

  const create = (kind: EntryKind) => tree.startCreate(createParent(), kind);

  const rows: React.ReactNode[] = [];
  const createRow = (depth: number) =>
    tree.creating && (
      <CreateRow key="__create" depth={depth} kind={tree.creating.kind} onSubmit={tree.submitCreate} onCancel={tree.cancelCreate} />
    );
  if (tree.creating?.parent === repo.path) rows.push(createRow(0));
  for (const { entry, depth } of tree.rows) {
    const rel = relativeTo(repo.path, entry.path);
    if (entry.path === tree.renaming) {
      rows.push(
        <CreateRow
          key={`__rename:${entry.path}`}
          depth={depth}
          kind={entry.is_dir ? "dir" : "file"}
          initial={entry.name}
          onSubmit={submitRename}
          onCancel={tree.cancelRename}
        />,
      );
      if (entry.is_dir && tree.creating?.parent === entry.path) rows.push(createRow(depth + 1));
      continue;
    }
    rows.push(
      <TreeRow
        key={entry.path}
        name={entry.name}
        path={entry.path}
        isDir={entry.is_dir}
        faded={entry.ignored || entry.system}
        depth={depth}
        open={tree.expanded.has(entry.path)}
        selected={entry.path === picked?.path}
        change={changes.get(rel)}
        hasChanges={entry.is_dir && changedDirs.has(rel)}
        dropTarget={dropDest === entry.path}
        onActivate={onActivate}
        onDragStart={startDrag}
      />,
    );
    if (entry.is_dir && tree.creating?.parent === entry.path) rows.push(createRow(depth + 1));
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <div
            role="tree"
            aria-label={`Files in ${repo.name}`}
            data-tree-root={repo.path}
            onContextMenuCapture={(e) => {
              const row = (e.target as HTMLElement).closest<HTMLElement>("[data-path]");
              const target = row ? { path: row.dataset.path!, isDir: row.dataset.dir === "1" } : null;
              setMenuTarget(target);
              if (target) setPicked(target);
            }}
            // Focusable by click, so ⌘C and ⌘V reach the tree (see useEntryCopy).
            tabIndex={-1}
            className={cn("min-h-0 flex-1 overflow-y-auto py-1.5 outline-none", dropDest === repo.path && "bg-primary/5 ring-1 ring-primary/40 ring-inset")}
          />
        }
      >
        {tree.rootError ? (
          <p className="px-3 py-4 text-[0.78125rem] text-destructive select-text">{tree.rootError}</p>
        ) : (
          <>
            {rows}
            {active && tree.loaded && tree.rows.length === 0 && !tree.creating && (
              <p className="px-3 py-6 text-center text-[0.78125rem] text-dim">This folder is empty. Right-click to add a file.</p>
            )}
          </>
        )}
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-48">
        <ContextMenuItem onClick={() => create("file")}>New File…</ContextMenuItem>
        <ContextMenuItem onClick={() => create("dir")}>New Folder…</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          onClick={() => revealInFileManager(target).catch(() => toast.error("Could not show it in the file manager"))}
        >
          Reveal in Finder
        </ContextMenuItem>
        <ContextMenuItem onClick={() => void copy(target)}>Copy Path</ContextMenuItem>
        {menuTarget && (
          <ContextMenuItem onClick={() => void copy(relativeTo(repo.path, menuTarget.path))}>Copy Relative Path</ContextMenuItem>
        )}
        <ContextMenuSeparator />
        {menuTarget && (
          <ContextMenuItem onClick={() => entryCopy.copy(menuTarget)}>
            Copy
            <ContextMenuShortcut>{IS_MAC ? "⌘C" : "Ctrl+C"}</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        <ContextMenuItem disabled={!hasCopied} onClick={() => void entryCopy.paste(menuTarget)}>
          Paste
          <ContextMenuShortcut>{IS_MAC ? "⌘V" : "Ctrl+V"}</ContextMenuShortcut>
        </ContextMenuItem>
        {menuTarget && <ContextMenuItem onClick={() => void entryCopy.duplicate(menuTarget)}>Duplicate</ContextMenuItem>}
        {menuTarget && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onClick={() => tree.startRename(menuTarget.path)}>Rename…</ContextMenuItem>
            <ContextMenuItem
              variant="destructive"
              onClick={() => setDeleting({ ...menuTarget, unsaved: unsavedFilesUnder(menuTarget.path) })}
            >
              Move to Trash…
            </ContextMenuItem>
          </>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem onClick={tree.refresh}>Refresh</ContextMenuItem>
      </ContextMenuContent>
      {dragging &&
        createPortal(
          <div
            className="pointer-events-none fixed z-50 flex max-w-60 items-center gap-1.5 rounded-md border bg-popover px-2 py-1 text-[0.75rem] text-popover-foreground shadow-md"
            style={{ left: dragging.x + 14, top: dragging.y + 14 }}
          >
            {dragging.entry.isDir ? <FolderIcon className="size-3.5 shrink-0" /> : <FileTypeIcon name={dragging.entry.name} className="size-3.5 shrink-0" />}
            <span className="truncate">{dragging.entry.name}</span>
          </div>,
          document.body,
        )}
      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move {deleting ? basename(deleting.path) : ""} to the Trash?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.isDir ? "The folder and everything in it go to the Trash. " : "The file goes to the Trash. "}
              You can put {deleting?.isDir ? "them" : "it"} back from there.
              {deleting && deleting.unsaved.length > 0 && (
                <>
                  {" "}
                  Unsaved edits are lost: {deleting.unsaved.map((p) => basename(p)).join(", ")}.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void confirmDelete()}>
              Move to Trash
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ContextMenu>
  );
}

