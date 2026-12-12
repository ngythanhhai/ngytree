import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronsDownUpIcon,
  FilePlusIcon,
  FilesIcon,
  FolderPlusIcon,
  GitBranchIcon,
  GitCompareIcon,
  RefreshCwIcon,
  SearchIcon,
} from "lucide-react";
import { useSelection } from "@/entities/file";
import { loadList, refreshGit, useGitStatus, type GitEntry, type Repo } from "@/entities/repo";
import { cn, dirname } from "@/shared/lib";
import { MenuLabel } from "@/shared/ui/menu-label";
import { useSearchRequest } from "../model/search-request";
import { useTree } from "../model/useTree";
import { ChangesList } from "./ChangesList";
import { FileTree, type EntryChanges } from "./FileTree";
import { GitPanel } from "./GitPanel";
import { SearchPanel } from "./SearchPanel";

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
    >
      {children}
    </button>
  );
}

const VIEWS = {
  files: { label: "Files", icon: FilesIcon },
  changes: { label: "Changes", icon: GitCompareIcon },
  search: { label: "Search", icon: SearchIcon },
  git: { label: "Git", icon: GitBranchIcon },
} as const;

/** The left sidebar for one repo: its folder tree, and the list of changed files. */
export function FileExplorer({ repo, active, entryChanges }: { repo: Repo; active: boolean; entryChanges: EntryChanges }) {
  const [view, setView] = useState<keyof typeof VIEWS>("files");
  const [searchFocus, setSearchFocus] = useState(0);
  // "Search in files" asked for by its shortcut: the repo on screen shows the search view.
  const searchRequest = useSearchRequest((s) => s.seq);
  const handledRequest = useRef(searchRequest);
  useEffect(() => {
    const fresh = searchRequest !== handledRequest.current;
    handledRequest.current = searchRequest;
    if (!fresh || !active) return;
    setView("search");
    setSearchFocus((k) => k + 1);
  }, [searchRequest, active]);
  const tree = useTree(repo.path, active);
  const status = useGitStatus(repo.path);
  const selectedPath = useSelection((s) => s.byRoot[repo.path]?.path);

  const { changes, changedDirs } = useMemo(() => {
    const byPath = new Map<string, GitEntry>();
    const dirs = new Set<string>();
    for (const entry of status?.entries ?? []) {
      byPath.set(entry.path, entry);
      for (let d = dirname(entry.path); d && d !== "." && d !== "/" && !dirs.has(d); d = dirname(d)) {
        dirs.add(d);
        if (!d.includes("/")) break;
      }
    }
    return { changes: byPath, changedDirs: dirs };
  }, [status]);

  const count = status?.entries.length ?? 0;
  // New items go next to what is selected: inside a folder, or beside a file.
  const newParent = () => {
    if (selectedPath && selectedPath.startsWith(repo.path)) {
      return tree.children[selectedPath] ? selectedPath : dirname(selectedPath);
    }
    return repo.path;
  };

  return (
    <div className={cn("min-h-0 flex-1 flex-col", active ? "flex" : "hidden")}>
      <div className="flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-y-0.5 border-b py-1 pr-1.5 pl-2">
        <div role="tablist" className="flex items-center gap-0.5">
          {(["files", "changes", "search", "git"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              title={VIEWS[v].label}
              aria-label={v === "changes" && count > 0 ? `${VIEWS[v].label} (${count})` : VIEWS[v].label}
              onClick={() => setView(v)}
              className={cn(
                "flex h-6 items-center gap-1.5 rounded-md px-2 font-medium",
                view === v ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <MenuLabel icon={VIEWS[v].icon} label={VIEWS[v].label} />
              {v === "changes" && count > 0 && (
                <span className="rounded-full bg-modified/15 px-1.5 font-mono text-[0.65625rem] text-modified">{count}</span>
              )}
            </button>
          ))}
        </div>
        {view === "files" && (
          <div className="flex items-center">
            <IconButton label="New file" onClick={() => tree.startCreate(newParent(), "file")}>
              <FilePlusIcon className="size-3.5" />
            </IconButton>
            <IconButton label="New folder" onClick={() => tree.startCreate(newParent(), "dir")}>
              <FolderPlusIcon className="size-3.5" />
            </IconButton>
            <IconButton label="Collapse all" onClick={tree.collapseAll}>
              <ChevronsDownUpIcon className="size-3.5" />
            </IconButton>
          </div>
        )}
        {view !== "search" && (
        <IconButton
          label="Refresh"
          onClick={() => {
            tree.refresh();
            void refreshGit(repo.path);
            // The Git view's lists include GitHub: refreshing asks again, however recent the last answer.
            if (view === "git" && status?.is_repo) for (const kind of ["branches", "pulls", "issues"] as const) void loadList(repo.path, kind, true);
          }}
        >
          <RefreshCwIcon className="size-3.5" />
        </IconButton>
        )}
      </div>
      {view === "files" && (
        <FileTree repo={repo} tree={tree} changes={changes} changedDirs={changedDirs} active={active} entryChanges={entryChanges} />
      )}
      {view === "changes" && <ChangesList repo={repo} status={status} />}
      {view === "search" && <SearchPanel repo={repo} focusKey={searchFocus} />}
      {view === "git" && <GitPanel repo={repo} status={status} active={active} />}
    </div>
  );
}
