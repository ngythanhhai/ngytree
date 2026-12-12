import { useState } from "react";
import { PlusIcon, XIcon } from "lucide-react";
import { unsavedFilesOf } from "@/entities/file";
import { useRepos, type Repo } from "@/entities/repo";
import { useSessions } from "@/entities/session";
import { basename, cn } from "@/shared/lib";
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
import { openRepoFolder } from "../model/open";

const accent = (hue: number) => ({ "--repo": `oklch(0.78 0.13 ${hue})` }) as React.CSSProperties;

function RepoTab({ repo, active, unread, onClose }: { repo: Repo; active: boolean; unread: boolean; onClose: () => void }) {
  const setActive = useRepos((s) => s.setActive);
  const showUnread = unread && !active;
  return (
    <div
      role="tab"
      aria-selected={active}
      tabIndex={0}
      title={repo.path}
      style={accent(repo.hue)}
      onClick={() => setActive(repo.id)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setActive(repo.id)}
      className={cn(
        "group relative flex h-8 max-w-52 min-w-0 shrink-0 items-center gap-2 rounded-md px-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
        active ? "bg-background text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      {/* New output in a background repo is the halo on its own dot and a brighter name, not a second dot. */}
      <span
        title={showUnread ? "New terminal output" : undefined}
        className={cn("size-2 shrink-0 rounded-full bg-repo", showUnread && "ring-[3px] ring-repo/35")}
      />
      <span className={cn("truncate font-medium", showUnread && "text-foreground")}>{repo.name}</span>
      <button
        type="button"
        aria-label={`Close ${repo.name}`}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="-mr-1 grid size-5 shrink-0 place-items-center rounded text-dim opacity-0 hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
      >
        <XIcon className="size-3.5" />
      </button>
      {active && <span className="absolute inset-x-2.5 -bottom-1 h-0.5 rounded-full bg-repo" />}
    </div>
  );
}

/** Names of the repo's files with unsaved edits. Read when asked, so typing does not re-render the bar. */
const unsavedOf = (repo: Repo) => unsavedFilesOf(repo.path).map(basename);

/**
 * The top bar: one tab per repo, "+" to open a folder, and `actions` at the right end.
 * Closing a repo asks first when it has sessions or unsaved files; `onClose` does the closing.
 */
export function RepoBar({ actions, onClose }: { actions?: React.ReactNode; onClose: (repo: Repo) => void }) {
  const repos = useRepos((s) => s.repos);
  const activeId = useRepos((s) => s.activeId);
  const sessions = useSessions((s) => s.sessions);
  const [closing, setClosing] = useState<{ repo: Repo; sessions: number; unsaved: string[] } | null>(null);

  const requestClose = (repo: Repo) => {
    const count = sessions.filter((s) => s.repoId === repo.id).length;
    const unsaved = unsavedOf(repo);
    if (count > 0 || unsaved.length > 0) setClosing({ repo, sessions: count, unsaved });
    else onClose(repo);
  };

  return (
    <header className="flex h-11 shrink-0 items-center gap-1 border-b bg-panel px-2 pb-1">
      <div role="tablist" aria-label="Repos" className="flex min-w-0 items-center gap-1 overflow-x-auto pb-1 pt-1">
        {repos.map((repo) => (
          <RepoTab
            key={repo.id}
            repo={repo}
            active={repo.id === activeId}
            unread={sessions.some((s) => s.repoId === repo.id && s.unread)}
            onClose={() => requestClose(repo)}
          />
        ))}
      </div>
      <button
        type="button"
        title="Open a folder (⌘O)"
        aria-label="Open a folder"
        onClick={() => void openRepoFolder()}
        className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <PlusIcon className="size-4" />
      </button>
      {actions && <div className="ml-auto flex shrink-0 items-center gap-0.5 pl-2">{actions}</div>}

      <AlertDialog open={closing !== null} onOpenChange={(open) => !open && setClosing(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close {closing?.repo.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {!!closing?.sessions && <>Its {closing.sessions} terminal session(s) will end. Anything running in them stops. </>}
              {!!closing?.unsaved.length && <>Unsaved changes in {closing.unsaved.join(", ")} will be lost.</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep open</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (closing) onClose(closing.repo);
                setClosing(null);
              }}
            >
              {closing?.unsaved.length ? "Discard and close" : "Close repo"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </header>
  );
}
