import { useEffect, useState } from "react";
import { FolderOpenIcon, XIcon } from "lucide-react";
import { openRepoFolder } from "@/features/repo-bar";
import { useRepos } from "@/entities/repo";
import { pathsMissing } from "@/shared/api";
import { basename, cn, dirname, hueFor } from "@/shared/lib";
import { Button } from "@/shared/ui/button";
import { IS_MAC } from "../model/useShortcuts";
import { HINTS, OPEN_FOLDER_HINT, keysFor } from "../model/shortcut-hints";

function Keys({ children }: { children: string }) {
  return (
    <kbd className="rounded border bg-secondary px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
      {children}
    </kbd>
  );
}

/** Which of the recent folders are gone from disk, so they are not offered as if they opened. */
function useMissing(paths: string[]): Set<string> {
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const key = paths.join("\n");
  useEffect(() => {
    if (paths.length === 0) {
      setMissing(new Set());
      return;
    }
    let live = true;
    pathsMissing(paths)
      .then((gone) => live && setMissing(new Set(gone)))
      .catch(() => live && setMissing(new Set()));
    return () => {
      live = false;
    };
    // `key` stands for the contents of `paths`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return missing;
}

function RecentFolders() {
  const recent = useRepos((s) => s.recent);
  const add = useRepos((s) => s.add);
  const forget = useRepos((s) => s.forget);
  const missing = useMissing(recent);

  /** Opens a recent folder, after checking it is still there: the list above may be a moment old. */
  const open = async (path: string) => {
    const gone = await pathsMissing([path]).catch(() => []);
    if (gone.length === 0) add(path);
    else useRepos.getState().forget(path);
  };

  if (recent.length === 0) {
    return <p className="text-dim">Folders you open will be listed here.</p>;
  }
  return (
    <ul className="-mx-2 flex flex-col">
      {recent.map((path) => {
        const gone = missing.has(path);
        return (
          <li
            key={path}
            style={{ "--repo": `oklch(0.78 0.13 ${hueFor(path)})` } as React.CSSProperties}
            className="group relative"
          >
            <button
              type="button"
              disabled={gone}
              title={gone ? `${path} is gone` : path}
              onClick={() => void open(path)}
              className={cn(
                // pr-9 keeps long names clear of the remove button that shows on hover.
                "flex w-full min-w-0 items-center gap-3 rounded-md py-1.5 pr-9 pl-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                gone ? "opacity-50" : "hover:bg-accent/60",
              )}
            >
              <span className="size-2 shrink-0 rounded-full bg-repo" />
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate font-medium", gone && "line-through")}>{basename(path)}</span>
                <span className="block truncate text-[0.75rem] text-dim">{gone ? "Folder not found" : dirname(path)}</span>
              </span>
            </button>
            <button
              type="button"
              aria-label={`Remove ${basename(path)} from the list`}
              onClick={() => forget(path)}
              className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded text-dim opacity-0 outline-none hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
            >
              <XIcon className="size-3.5" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** What shows when no repo is open: open a folder, pick up where you left off, learn the keys. */
export function EmptyState() {
  return (
    <div className="flex-1 overflow-auto">
      <div className="mx-auto grid min-h-full w-full max-w-3xl content-center gap-x-16 gap-y-10 px-8 py-12 md:grid-cols-2">
        <section className="flex flex-col items-start gap-5">
          <div className="flex flex-col gap-2">
            <h1 className="font-mono text-3xl font-medium tracking-tight">NgyTree</h1>
            <p className="max-w-xs text-muted-foreground">
              Repos, terminals and coding agents in one window. Each repo keeps its own files and sessions.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button size="lg" onClick={() => void openRepoFolder()}>
              <FolderOpenIcon /> Open folder
            </Button>
            <Keys>{keysFor(OPEN_FOLDER_HINT, IS_MAC)}</Keys>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-[0.75rem] font-medium text-muted-foreground">Recent</h2>
          <RecentFolders />
        </section>

        <section className="flex flex-col gap-3 md:col-span-2">
          <h2 className="text-[0.75rem] font-medium text-muted-foreground">Keyboard</h2>
          <dl className="grid gap-x-16 gap-y-2 sm:grid-cols-2">
            {HINTS.map((hint) => (
              <div key={hint.action} className="flex items-center justify-between gap-4 border-b border-border/60 pb-2">
                <dt>{hint.label}</dt>
                <dd>
                  <Keys>{keysFor(hint, IS_MAC)}</Keys>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  );
}
