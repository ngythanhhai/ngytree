import { useSelection } from "@/entities/file";
import { badgeFor, type GitStatus, type Repo } from "@/entities/repo";
import { basename, cn, dirname, joinPath } from "@/shared/lib";

export function ChangesList({ repo, status }: { repo: Repo; status: GitStatus | undefined }) {
  const selectedPath = useSelection((s) => s.byRoot[repo.path]?.path);
  const openFile = useSelection((s) => s.open);

  if (!status) return <p className="px-3 py-6 text-center text-[0.78125rem] text-dim">Reading git status…</p>;
  if (!status.is_repo) {
    return <p className="px-3 py-6 text-center text-[0.78125rem] text-dim">This folder is not a git repository.</p>;
  }
  if (status.entries.length === 0) {
    return <p className="px-3 py-6 text-center text-[0.78125rem] text-dim">No changes. The working tree is clean.</p>;
  }
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto p-1.5" aria-label="Changed files">
      {status.entries.map((entry) => {
        const abs = joinPath(repo.path, entry.path);
        const badge = badgeFor(entry.kind);
        const dir = dirname(entry.path);
        return (
          <li key={entry.path}>
            <button
              type="button"
              title={entry.path}
              onClick={() => openFile(repo.path, abs)}
              className={cn(
                "flex h-6 w-full items-center gap-2 rounded-sm px-2 text-left text-[0.78125rem]",
                abs === selectedPath ? "bg-accent" : "hover:bg-accent/50",
              )}
            >
              <span className={cn("w-3 shrink-0 text-center font-mono text-[0.6875rem]", badge.tone)} title={badge.label}>
                {badge.letter}
              </span>
              <span className={cn("shrink-0", entry.kind === "deleted" && "line-through", badge.tone)}>{basename(entry.path)}</span>
              {entry.path.includes("/") && <span className="min-w-0 truncate text-[0.71875rem] text-dim">{dir}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
