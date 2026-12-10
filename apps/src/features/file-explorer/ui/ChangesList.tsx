import { useMemo } from "react";
import { MinusIcon, PlusIcon } from "lucide-react";
import { useSelection } from "@/entities/file";
import {
  badgeFor,
  gitCommit,
  gitStage,
  gitUnstage,
  groupChanges,
  refreshGit,
  type ChangeRow,
  type GitStatus,
  type Repo,
} from "@/entities/repo";
import { errorMessage } from "@/shared/api";
import { basename, cn, dirname, joinPath, toast } from "@/shared/lib";
import { Button } from "@/shared/ui/button";
import { useCommitDrafts } from "../model/commit-draft";

const IS_MAC = navigator.platform.toLowerCase().includes("mac");

function SideButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-5 shrink-0 place-items-center rounded-sm text-muted-foreground opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function Group({
  title,
  rows,
  root,
  selectedPath,
  busy,
  action,
  onAction,
  onActionAll,
  onOpen,
}: {
  title: string;
  rows: ChangeRow[];
  root: string;
  selectedPath: string | undefined;
  busy: boolean;
  action: "stage" | "unstage";
  onAction: (rows: ChangeRow[]) => void;
  onActionAll: () => void;
  onOpen: (path: string) => void;
}) {
  const Icon = action === "stage" ? PlusIcon : MinusIcon;
  const verb = action === "stage" ? "Stage" : "Unstage";
  return (
    <section aria-label={title} className="mt-1.5 first:mt-0">
      <div className="group/row flex h-6 items-center gap-1 pr-1 pl-2">
        <h3 className="flex-1 text-[0.6875rem] font-medium tracking-wide text-dim uppercase">
          {title} <span className="font-mono tabular-nums">{rows.length}</span>
        </h3>
        <SideButton label={`${verb} all`} onClick={onActionAll} disabled={busy}>
          <Icon className="size-3.5" />
        </SideButton>
      </div>
      <ul>
        {rows.map((row) => {
          const { entry, kind } = row;
          const abs = joinPath(root, entry.path);
          const badge = badgeFor(kind);
          const dir = dirname(entry.path);
          return (
            <li
              key={entry.path}
              className={cn("group/row flex h-6 items-center rounded-sm pr-1", abs === selectedPath ? "bg-accent" : "hover:bg-accent/50")}
            >
              <button
                type="button"
                title={entry.original ? `${entry.original} → ${entry.path}` : entry.path}
                onClick={() => onOpen(abs)}
                className="flex h-full min-w-0 flex-1 items-center gap-2 px-2 text-left text-[0.78125rem] outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                <span className={cn("w-3 shrink-0 text-center font-mono text-[0.6875rem]", badge.tone)} title={badge.label}>
                  {badge.letter}
                </span>
                <span className={cn("shrink-0", kind === "deleted" && "line-through", badge.tone)}>{basename(entry.path)}</span>
                {entry.path.includes("/") && <span className="min-w-0 truncate text-[0.71875rem] text-dim">{dir}</span>}
              </button>
              <SideButton label={`${verb} ${basename(entry.path)}`} onClick={() => onAction([row])} disabled={busy}>
                <Icon className="size-3.5" />
              </SideButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The Changes view: a commit box, then what is staged and what is not, each file stageable on its own. */
export function ChangesList({ repo, status }: { repo: Repo; status: GitStatus | undefined }) {
  const selectedPath = useSelection((s) => s.byRoot[repo.path]?.path);
  const openFile = useSelection((s) => s.open);
  const message = useCommitDrafts((s) => s.drafts[repo.path] ?? "");
  const setMessage = useCommitDrafts((s) => s.set);
  const busy = useCommitDrafts((s) => !!s.busy[repo.path]);
  const { staged, unstaged } = useMemo(() => groupChanges(status?.entries ?? []), [status]);

  if (!status) return <p className="px-3 py-6 text-center text-[0.78125rem] text-dim">Reading git status…</p>;
  if (!status.is_repo) {
    return <p className="px-3 py-6 text-center text-[0.78125rem] text-dim">This folder is not a git repository.</p>;
  }

  /** Runs one git action at a time; git's message shows on failure. Status refreshes either way. */
  const run = async (action: () => Promise<unknown>, failure: string) => {
    const drafts = useCommitDrafts.getState();
    if (drafts.busy[repo.path]) return;
    drafts.setBusy(repo.path, true);
    try {
      await action();
    } catch (e) {
      toast.error(`${failure}: ${errorMessage(e)}`);
    } finally {
      useCommitDrafts.getState().setBusy(repo.path, false);
      void refreshGit(repo.path);
    }
  };
  const stage = (rows: ChangeRow[]) => void run(() => gitStage(repo.path, rows.map((r) => r.entry.path)), "Could not stage");
  // A staged rename's old path is found again by the backend.
  const unstage = (rows: ChangeRow[]) => void run(() => gitUnstage(repo.path, rows.map((r) => r.entry.path)), "Could not unstage");

  const elsewhere = status.staged_elsewhere;
  const toCommit = staged.length + elsewhere;
  const blocked = !toCommit ? "Stage the changes to commit first" : !message.trim() ? "Write a commit message first" : null;
  const commit = () => {
    if (blocked || busy) return;
    void run(async () => {
      const hash = await gitCommit(repo.path, message);
      setMessage(repo.path, "");
      toast.info(`Committed ${hash}`);
    }, "Could not commit");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-1.5 border-b p-2">
        <textarea
          value={message}
          rows={3}
          spellCheck
          aria-label="Commit message"
          placeholder={`Message (${IS_MAC ? "⌘" : "Ctrl+"}↩ to commit)`}
          readOnly={busy}
          onChange={(e) => setMessage(repo.path, e.target.value)}
          onKeyDown={(e) => {
            // Enter that confirms an IME candidate (Japanese, Chinese, Korean) must not commit.
            if (e.key === "Enter" && (IS_MAC ? e.metaKey : e.ctrlKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              commit();
            }
          }}
          className="field-sizing-content max-h-40 min-h-[3.25rem] w-full resize-none rounded-md border bg-background px-2 py-1.5 text-[0.78125rem] leading-snug outline-none select-text placeholder:text-dim focus-visible:ring-2 focus-visible:ring-ring/60"
        />
        <Button size="sm" className="w-full" disabled={!!blocked || busy} title={blocked ?? undefined} onClick={commit}>
          {busy ? "Working…" : toCommit ? `Commit ${toCommit} file${toCommit > 1 ? "s" : ""}` : "Commit"}
        </Button>
        {elsewhere > 0 && (
          <p className="text-[0.6875rem] leading-snug text-modified">
            {elsewhere} staged file{elsewhere > 1 ? "s" : ""} outside this folder will be committed too.
          </p>
        )}
      </div>
      {status.entries.length === 0 ? (
        <p className="px-3 py-6 text-center text-[0.78125rem] text-dim">No changes. The working tree is clean.</p>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {staged.length > 0 && (
            <Group
              title="Staged"
              rows={staged}
              root={repo.path}
              selectedPath={selectedPath}
              busy={busy}
              action="unstage"
              onAction={unstage}
              onActionAll={() => unstage(staged)}
              onOpen={(path) => openFile(repo.path, path)}
            />
          )}
          {unstaged.length > 0 && (
            <Group
              title="Changes"
              rows={unstaged}
              root={repo.path}
              selectedPath={selectedPath}
              busy={busy}
              action="stage"
              onAction={stage}
              onActionAll={() => stage(unstaged)}
              onOpen={(path) => openFile(repo.path, path)}
            />
          )}
        </div>
      )}
    </div>
  );
}
