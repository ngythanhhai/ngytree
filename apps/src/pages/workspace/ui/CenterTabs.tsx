import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { PlusIcon, XIcon } from "lucide-react";
import { FileTypeIcon, useDocs, useSelection } from "@/entities/file";
import type { Repo } from "@/entities/repo";
import { closeSession, NewSessionMenu, SessionIcon, sessionName, useSessions, type Session } from "@/entities/session";
import { basename, cn, dirname, relativeTo } from "@/shared/lib";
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
import { closeFileNow, requestCloseFile, usePendingClose } from "../model/close-file";

export type Tab = "terminal" | "file";

/**
 * One tab. `current` marks the tab its row would show; `onScreen` adds that this
 * row is the one on screen, which is when the tab gets the accent bar.
 */
function TabItem({
  current,
  onScreen,
  title,
  icon,
  label,
  hint,
  trailing,
  onSelect,
  onClose,
  closeLabel,
}: {
  current: boolean;
  onScreen: boolean;
  title: string;
  icon: ReactNode;
  label: string;
  hint?: ReactNode;
  /** Shown in place of the close button until hover, such as an unsaved dot. */
  trailing?: ReactNode;
  onSelect: () => void;
  onClose: () => void;
  closeLabel: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (current) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);

  return (
    <div
      ref={ref}
      role="tab"
      tabIndex={0}
      aria-selected={current && onScreen}
      title={title}
      onClick={onSelect}
      onAuxClick={(e) => {
        // Middle click closes, as in a browser.
        if (e.button === 1) onClose();
      }}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "group/tab relative flex h-full max-w-56 min-w-0 shrink-0 cursor-default items-center gap-1.5 rounded-t-md pr-1 pl-2.5 text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset",
        current && onScreen
          ? "bg-background text-foreground"
          : current
            ? "bg-background/40 text-foreground"
            : "text-muted-foreground hover:bg-background/30 hover:text-foreground",
      )}
    >
      {icon}
      <span className="min-w-0 truncate">{label}</span>
      {hint && <span className="min-w-0 shrink truncate text-[11px] text-dim">{hint}</span>}
      <span className="relative grid size-5 shrink-0 place-items-center">
        {trailing && <span className="group-hover/tab:invisible">{trailing}</span>}
        <button
          type="button"
          aria-label={closeLabel}
          title={closeLabel}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className={cn(
            "absolute inset-0 grid place-items-center rounded text-dim outline-none hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/60",
            trailing ? "opacity-0 group-hover/tab:opacity-100" : current ? "opacity-100" : "opacity-0 group-hover/tab:opacity-100",
          )}
        >
          <XIcon className="size-3.5" />
        </button>
      </span>
      {current && onScreen && <span className="absolute inset-x-1.5 top-0 h-0.5 rounded-full bg-repo" />}
    </div>
  );
}

function Row({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn("flex shrink-0 items-end gap-0.5 overflow-x-auto bg-panel px-1.5 [scrollbar-width:none]", className)}
    >
      {children}
    </div>
  );
}

function TerminalRow({ repo, onScreen, onShow }: { repo: Repo; onScreen: boolean; onShow: () => void }) {
  const all = useSessions((s) => s.sessions);
  const activeId = useSessions((s) => s.activeByRepo[repo.id]);
  const setActive = useSessions((s) => s.setActive);
  const sessions = useMemo(() => all.filter((s: Session) => s.repoId === repo.id), [all, repo.id]);

  return (
    <Row label="Terminals" className="h-9 pt-1">
      {sessions.map((s) => (
        <TabItem
          key={s.id}
          current={s.id === activeId}
          onScreen={onScreen}
          title={sessionName(s)}
          icon={<SessionIcon kind={s.kind} />}
          label={sessionName(s)}
          trailing={
            s.status === "exited" ? (
              <span className="size-2 rounded-full border border-dim" title="Exited" />
            ) : s.unread ? (
              <span className="size-2 rounded-full bg-primary" title="New output" />
            ) : undefined
          }
          onSelect={() => {
            setActive(repo.id, s.id);
            onShow();
          }}
          onClose={() => closeSession(s.id)}
          closeLabel={`Close ${sessionName(s)}`}
        />
      ))}
      <NewSessionMenu
        repo={repo}
        onStarted={onShow}
        trigger={
          <button
            type="button"
            title="New terminal or agent"
            aria-label="New terminal or agent"
            className="mb-1 ml-0.5 grid size-7 shrink-0 place-items-center self-end rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-popup-open:bg-accent data-popup-open:text-foreground"
          >
            <PlusIcon className="size-4" />
          </button>
        }
      />
    </Row>
  );
}

function FileRow({ repo, onScreen, onShow }: { repo: Repo; onScreen: boolean; onShow: () => void }) {
  const selection = useSelection((s) => s.byRoot[repo.path]);
  const openFile = useSelection((s) => s.open);
  const docs = useDocs((s) => s.docs);
  const paths = useMemo(() => selection?.open ?? [], [selection]);
  // Files that share a name also show their folder, so their tabs can be told apart.
  const shared = useMemo(() => {
    const seen = new Map<string, number>();
    for (const p of paths) seen.set(basename(p), (seen.get(basename(p)) ?? 0) + 1);
    return seen;
  }, [paths]);

  if (!paths.length) return null;
  return (
    <Row label="Open files" className="h-8 border-t border-border/60 pt-0.5">
      {paths.map((path) => {
        const name = basename(path);
        const dir = dirname(relativeTo(repo.path, path));
        return (
          <TabItem
            key={path}
            current={path === selection?.path}
            onScreen={onScreen}
            title={relativeTo(repo.path, path)}
            icon={<FileTypeIcon name={name} className="size-3.5 shrink-0 text-muted-foreground" />}
            label={name}
            hint={(shared.get(name) ?? 0) > 1 && dir && dir !== "." ? dir : undefined}
            trailing={docs[path]?.dirty ? <span className="block size-2 rounded-full bg-modified" title="Unsaved changes" /> : undefined}
            onSelect={() => {
              openFile(repo.path, path);
              onShow();
            }}
            onClose={() => requestCloseFile(repo.path, path)}
            closeLabel={`Close ${name}`}
          />
        );
      })}
    </Row>
  );
}

/**
 * The tabs above the main area, in two rows: terminals and agents, always there,
 * with "+" to start another; and open files, shown once a file is open. The
 * area below shows the current tab of whichever row was used last.
 */
export function CenterTabs({ repo, tab, onChange }: { repo: Repo; tab: Tab; onChange: (tab: Tab) => void }) {
  const pending = usePendingClose((s) => s.pending);
  const dismiss = () => usePendingClose.setState({ pending: null });

  return (
    <div className="shrink-0 border-b">
      <TerminalRow repo={repo} onScreen={tab === "terminal"} onShow={() => onChange("terminal")} />
      <FileRow repo={repo} onScreen={tab === "file"} onShow={() => onChange("file")} />

      <AlertDialog open={pending !== null} onOpenChange={(open) => !open && dismiss()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close {pending ? basename(pending.path) : ""}?</AlertDialogTitle>
            <AlertDialogDescription>It has unsaved changes. Closing it drops them.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pending) closeFileNow(pending.root, pending.path);
                dismiss();
              }}
            >
              Close and discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
