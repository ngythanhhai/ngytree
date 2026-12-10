import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Columns2Icon, PlusIcon, RectangleHorizontalIcon, XIcon } from "lucide-react";
import { FileTypeIcon, useDocs, useSelection } from "@/entities/file";
import type { Repo } from "@/entities/repo";
import { closeSession, NewSessionMenu, SessionIcon, sessionName, useSessions, type Session } from "@/entities/session";
import { basename, cn, dirname, relativeTo, useReorder } from "@/shared/lib";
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
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/shared/ui/context-menu";
import { closeFileNow, requestCloseFile, usePendingClose } from "../model/close-file";
import { toggleSplit } from "../model/split-terminal";

const IS_MAC = navigator.platform.toLowerCase().includes("mac");
const SPLIT_KEYS = IS_MAC ? "⌘\\" : "Ctrl+Shift+\\";

export type Tab = "terminal" | "file";

/**
 * One tab, drawn as a box. `current` marks the tab its row would show (a grey
 * box); `onScreen` adds that this row is the one on screen (a box in the repo colour).
 */
function TabItem({
  current,
  otherPane,
  onScreen,
  title,
  icon,
  label,
  hint,
  trailing,
  onSelect,
  onClose,
  closeLabel,
  reorder,
  dragging,
  dropSide,
  onMoveBy,
}: {
  current: boolean;
  /** Shown in the other, unfocused pane of a split view. */
  otherPane?: boolean;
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
  /** Drag handlers from `useReorder`. */
  reorder: React.HTMLAttributes<HTMLDivElement>;
  /** This tab is being dragged. */
  dragging?: boolean;
  /** The dragged tab would land on this side of this tab. */
  dropSide?: "before" | "after";
  /** Moves the tab one place left (-1) or right (1): Option+Shift+Arrow. */
  onMoveBy: (delta: -1 | 1) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (current) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);

  return (
    <div
      {...reorder}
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
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        } else if (e.altKey && e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          onMoveBy(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
      className={cn(
        "group/tab relative flex h-full max-w-56 min-w-0 shrink-0 cursor-default items-center gap-1.5 rounded-md pr-1 pl-2.5 text-[0.78125rem] outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset",
        dragging && "opacity-50",
        current && onScreen
          ? "bg-repo/15 text-foreground ring-1 ring-repo/45 ring-inset"
          : otherPane && onScreen
            ? "text-foreground ring-1 ring-repo/30 ring-inset hover:bg-accent/60"
            : current
              ? "bg-accent text-foreground"
              : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      {dropSide && (
        <span
          aria-hidden
          className={cn("pointer-events-none absolute inset-y-0.5 w-0.5 rounded-full bg-repo", dropSide === "before" ? "-left-[3px]" : "-right-[3px]")}
        />
      )}
      {icon}
      <span className="min-w-0 truncate">{label}</span>
      {hint && <span className="min-w-0 shrink truncate text-[0.6875rem] text-dim">{hint}</span>}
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
    </div>
  );
}

function Row({
  label,
  className,
  children,
  ref,
}: {
  label: string;
  className?: string;
  children: ReactNode;
  ref?: React.Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={ref}
      role="tablist"
      aria-label={label}
      className={cn("flex shrink-0 items-center gap-1 overflow-x-auto bg-panel px-1.5 [scrollbar-width:none]", className)}
    >
      {children}
    </div>
  );
}

function TerminalRow({ repo, onScreen, onShow }: { repo: Repo; onScreen: boolean; onShow: () => void }) {
  const all = useSessions((s) => s.sessions);
  const activeId = useSessions((s) => s.activeByRepo[repo.id]);
  const split = useSessions((s) => s.splitByRepo[repo.id]);
  const setActive = useSessions((s) => s.setActive);
  /** The session a right-click landed on. */
  const [menuId, setMenuId] = useState<number | null>(null);
  const sessions = useMemo(() => all.filter((s: Session) => s.repoId === repo.id), [all, repo.id]);
  const keys = useMemo(() => sessions.map((s) => String(s.id)), [sessions]);
  const { rowRef, itemProps, dropState, moveBy } = useReorder(keys, (key, spot) =>
    useSessions.getState().move(Number(key), Number(spot.target), spot.after),
  );

  const menuSession = sessions.find((s) => s.id === menuId);
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<div className="flex min-w-0 shrink-0" />}
        onContextMenuCapture={(e: React.MouseEvent) => {
          const tab = (e.target as HTMLElement).closest<HTMLElement>("[data-reorder-key]");
          setMenuId(tab ? Number(tab.dataset.reorderKey) : null);
        }}
      >
        <Row label="Terminals" className="h-9 min-w-0 flex-1 py-1" ref={rowRef}>
          {sessions.map((s) => (
            <TabItem
              key={s.id}
              reorder={itemProps(String(s.id))}
              {...dropState(String(s.id))}
              onMoveBy={(delta) => moveBy(String(s.id), delta)}
              current={s.id === activeId}
              otherPane={split?.other === s.id}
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
                className="ml-0.5 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-popup-open:bg-accent data-popup-open:text-foreground"
              >
                <PlusIcon className="size-4" />
              </button>
            }
          />
          {sessions.length > 0 && (
            <button
              type="button"
              title={split ? `Back to one pane (${SPLIT_KEYS})` : `Split with a new terminal on the right (${SPLIT_KEYS})`}
              aria-label={split ? "Back to one pane" : "Split with a new terminal"}
              aria-pressed={!!split}
              onClick={() => {
                void toggleSplit(repo);
                onShow();
              }}
              className={cn(
                "grid size-7 shrink-0 place-items-center rounded-md outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60",
                split ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {split ? <RectangleHorizontalIcon className="size-4" /> : <Columns2Icon className="size-4" />}
            </button>
          )}
        </Row>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-48">
        {menuSession && menuSession.id !== activeId && menuSession.id !== split?.other && (
          <ContextMenuItem
            onClick={() => {
              if (split) {
                // Replace what the focused pane shows.
                setActive(repo.id, menuSession.id);
              } else {
                useSessions.getState().split(repo.id, menuSession.id);
              }
              onShow();
            }}
          >
            {split ? "Show in Focused Pane" : "Open in Split Right"}
          </ContextMenuItem>
        )}
        <ContextMenuItem
          onClick={() => {
            void toggleSplit(repo);
            onShow();
          }}
        >
          {split ? "Back to One Pane" : "Split with New Terminal"}
        </ContextMenuItem>
        {menuSession && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onClick={() => closeSession(menuSession.id)}>Close {sessionName(menuSession)}</ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

function FileRow({ repo, onScreen, onShow }: { repo: Repo; onScreen: boolean; onShow: () => void }) {
  const selection = useSelection((s) => s.byRoot[repo.path]);
  const openFile = useSelection((s) => s.open);
  const docs = useDocs((s) => s.docs);
  const paths = useMemo(() => selection?.open ?? [], [selection]);
  const { rowRef, itemProps, dropState, moveBy } = useReorder(paths, (key, spot) =>
    useSelection.getState().move(repo.path, key, spot.target, spot.after),
  );
  // Files that share a name also show their folder, so their tabs can be told apart.
  const shared = useMemo(() => {
    const seen = new Map<string, number>();
    for (const p of paths) seen.set(basename(p), (seen.get(basename(p)) ?? 0) + 1);
    return seen;
  }, [paths]);

  if (!paths.length) return null;
  return (
    <Row label="Open files" className="h-8 border-t border-border/60 py-1" ref={rowRef}>
      {paths.map((path) => {
        const name = basename(path);
        const dir = dirname(relativeTo(repo.path, path));
        return (
          <TabItem
            key={path}
            reorder={itemProps(path)}
            {...dropState(path)}
            onMoveBy={(delta) => moveBy(path, delta)}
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
