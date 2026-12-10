import { memo, useState } from "react";
import { ChevronRightIcon, FolderIcon, FolderOpenIcon } from "lucide-react";
import { useSelection, type EntryKind } from "@/entities/file";
import { badgeFor, type GitEntry, type Repo } from "@/entities/repo";
import { revealInFileManager } from "@/shared/api";
import { cn, dirname, relativeTo, toast } from "@/shared/lib";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/shared/ui/context-menu";
import { FileTypeIcon } from "@/entities/file";
import type { Tree } from "../model/useTree";
import { CreateRow } from "./CreateRow";

interface RowProps {
  name: string;
  path: string;
  isDir: boolean;
  depth: number;
  open: boolean;
  selected: boolean;
  change: GitEntry | undefined;
  hasChanges: boolean;
  onActivate: (path: string, isDir: boolean) => void;
}

const TreeRow = memo(function TreeRow({ name, path, isDir, depth, open, selected, change, hasChanges, onActivate }: RowProps) {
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
        className={cn(
          "flex h-6 cursor-default items-center gap-1.5 rounded-sm pr-2 text-[0.78125rem]",
          selected ? "bg-accent text-foreground" : "hover:bg-accent/50",
          change?.kind === "deleted" && "line-through",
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

export function FileTree({
  repo,
  tree,
  changes,
  changedDirs,
  active,
}: {
  repo: Repo;
  tree: Tree;
  changes: ReadonlyMap<string, GitEntry>;
  changedDirs: ReadonlySet<string>;
  active: boolean;
}) {
  const selectedPath = useSelection((s) => s.byRoot[repo.path]?.path);
  const openFile = useSelection((s) => s.open);
  const [menuTarget, setMenuTarget] = useState<{ path: string; isDir: boolean } | null>(null);

  const onActivate = (path: string, isDir: boolean) => {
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
    rows.push(
      <TreeRow
        key={entry.path}
        name={entry.name}
        path={entry.path}
        isDir={entry.is_dir}
        depth={depth}
        open={tree.expanded.has(entry.path)}
        selected={entry.path === selectedPath}
        change={changes.get(rel)}
        hasChanges={entry.is_dir && changedDirs.has(rel)}
        onActivate={onActivate}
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
            onContextMenuCapture={(e) => {
              const row = (e.target as HTMLElement).closest<HTMLElement>("[data-path]");
              setMenuTarget(row ? { path: row.dataset.path!, isDir: row.dataset.dir === "1" } : null);
            }}
            className="min-h-0 flex-1 overflow-y-auto py-1.5"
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
        <ContextMenuItem onClick={tree.refresh}>Refresh</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

