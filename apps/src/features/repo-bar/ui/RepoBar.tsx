import { useState } from "react";
import { PlusIcon, XIcon } from "lucide-react";
import { useRepos, type Repo } from "@/entities/repo";
import { closeRepoSessions, useSessions } from "@/entities/session";
import { cn } from "@/shared/lib";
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
      <span className="size-2 shrink-0 rounded-full bg-repo" />
      <span className="truncate font-medium">{repo.name}</span>
      {unread && !active && <span className="size-1.5 shrink-0 rounded-full bg-primary" title="New terminal output" />}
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

/** The top bar: one tab per repo, "+" to open a folder, and `actions` at the right end. */
export function RepoBar({ actions }: { actions?: React.ReactNode }) {
  const repos = useRepos((s) => s.repos);
  const activeId = useRepos((s) => s.activeId);
  const remove = useRepos((s) => s.remove);
  const sessions = useSessions((s) => s.sessions);
  const [closing, setClosing] = useState<Repo | null>(null);

  const countOf = (repo: Repo) => sessions.filter((s) => s.repoId === repo.id).length;

  const close = (repo: Repo) => {
    closeRepoSessions(repo.id);
    remove(repo.id);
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
            onClose={() => (countOf(repo) > 0 ? setClosing(repo) : close(repo))}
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
            <AlertDialogTitle>Close {closing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its {closing ? countOf(closing) : 0} terminal session(s) will end. Anything running in them stops.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep open</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (closing) close(closing);
                setClosing(null);
              }}
            >
              Close repo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </header>
  );
}
