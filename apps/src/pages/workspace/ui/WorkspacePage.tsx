import { Activity, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PanelLeftDashedIcon, PanelLeftIcon, PanelRightDashedIcon, PanelRightIcon, SettingsIcon } from "lucide-react";
import { ChatHistory } from "@/features/chat-history";
import { FileTab, preloadEditor } from "@/features/editor";
import { FileExplorer, requestSearch } from "@/features/file-explorer";
import { QuickOpen } from "@/features/quick-open";
import { openRepoFolder, RepoBar } from "@/features/repo-bar";
import { SessionList } from "@/features/session-list";
import { SettingsDialog } from "@/features/settings";
import { StatusBar } from "@/features/status-bar";
import { TerminalHost } from "@/features/terminal";
import { useChatLinkPolling } from "@/entities/chat";
import { useSelection } from "@/entities/file";
import { useActiveRepo, useGitPolling, useRepos } from "@/entities/repo";
import { startSession, useSessions } from "@/entities/session";
import { cn, usePanelWidth } from "@/shared/lib";
import { ErrorBoundary, ResizeHandle } from "@/shared/ui";
import { requestCloseFile } from "../model/close-file";
import { closeRepo } from "../model/close-repo";
import { entryChanges } from "../model/entry-changes";
import { useLayout } from "../model/layout";
import { openDropped } from "../model/open-dropped";
import { toggleSplit } from "../model/split-terminal";
import { useFileViewDrop } from "../model/useFileViewDrop";
import { useShortcuts } from "../model/useShortcuts";
import { CenterTabs, type Tab } from "./CenterTabs";
import { EmptyState } from "./EmptyState";

/** How long after start the editor starts loading in the background. */
const PRELOAD_EDITOR_MS = 1500;

function BarButton({
  label,
  hint,
  pressed,
  onClick,
  children,
}: {
  label: string;
  hint: string;
  pressed?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={`${label} (${hint})`}
      onClick={onClick}
      className={cn(
        "grid size-7 place-items-center rounded-md outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60",
        pressed === false ? "text-dim" : "text-muted-foreground",
      )}
    >
      {children}
    </button>
  );
}

export function WorkspacePage() {
  const repos = useRepos((s) => s.repos);
  const repo = useActiveRepo();
  const setActive = useRepos((s) => s.setActive);
  const [tab, setTab] = useState<Tab>("terminal");
  // The editor is heavy: mount it on first use, then keep it so its state survives tab switches.
  const [fileTabUsed, setFileTabUsed] = useState(false);
  const left = usePanelWidth("files", 264, 180, 480, "right");
  const right = usePanelWidth("sessions", 272, 160, 560, "left");
  const showLeft = useLayout((s) => s.left);
  const showRight = useLayout((s) => s.right);
  const toggle = useLayout((s) => s.toggle);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quickOpenShown, setQuickOpenShown] = useState(false);

  useGitPolling(repo?.path ?? null);

  // Load the editor in the background once the window has settled, so the first
  // file opens straight away. WebKit has no requestIdleCallback; a delay will do.
  useEffect(() => {
    const timer = setTimeout(preloadEditor, PRELOAD_EDITOR_MS);
    return () => clearTimeout(timer);
  }, []);
  // Chat links only feed the right sidebar, so they wait while it is hidden.
  useChatLinkPolling(useSessions((s) => s.sessions.some((x) => x.status === "running")) && showRight);

  const selection = useSelection((s) => (repo ? s.byRoot[repo.path] : undefined));
  const seen = useRef<{ repoId: string | null; seq: number | undefined }>({ repoId: null, seq: undefined });
  useEffect(() => {
    // Picking a file, even the one already open, brings the File tab forward. Switching
    // to another repo that happens to have a file selected must not.
    const now = { repoId: repo?.id ?? null, seq: selection?.seq };
    const before = seen.current;
    seen.current = now;
    // A seq of 0 is a tab added in the background (a file dropped on a terminal): nothing to bring forward.
    if (now.repoId === before.repoId && now.seq && now.seq !== before.seq) setTab("file");
  }, [repo?.id, selection?.seq]);
  // The file row only exists while a file is open; with none, the terminal shows.
  const view: Tab = tab === "file" && selection?.path ? "file" : "terminal";
  const tabRef = useRef(view);
  tabRef.current = view;
  // Files dropped on the File view open as tabs (on a terminal they type their paths, and open in the background).
  const dropOnFileView = useCallback(
    (paths: string[]) => {
      if (repo) void openDropped(repo, paths, true);
    },
    [repo],
  );
  const fileViewDropping = useFileViewDrop(view === "file" && repo !== null, dropOnFileView);
  useEffect(() => {
    if (view === "file") setFileTabUsed(true);
  }, [view]);

  // Every repo gets a terminal the first time it is shown.
  useEffect(() => {
    if (!repo) return;
    const { autoStarted, markAutoStarted } = useSessions.getState();
    if (autoStarted[repo.id]) return;
    markAutoStarted(repo.id);
    if (!useSessions.getState().sessions.some((s) => s.repoId === repo.id)) void startSession(repo.id, repo.path);
  }, [repo]);

  const shortcuts = useMemo(() => {
    const step = (delta: number) => {
      const { repos: all, activeId } = useRepos.getState();
      if (all.length < 2) return;
      const index = all.findIndex((r) => r.id === activeId);
      setActive(all[(index + delta + all.length) % all.length].id);
    };
    return {
      newSession: () => {
        if (!repo) return;
        void startSession(repo.id, repo.path);
        setTab("terminal");
      },
      openFolder: () => void openRepoFolder(),
      showTerminal: () => setTab("terminal"),
      showFile: () => setTab("file"),
      closeTab: () => {
        // Only file tabs: Cmd+W closing a terminal would kill a running agent by accident.
        const shown = repo ? useSelection.getState().byRoot[repo.path]?.path : undefined;
        if (repo && shown && tabRef.current === "file") requestCloseFile(repo.path, shown);
      },
      toggleLeft: () => toggle("left"),
      toggleRight: () => toggle("right"),
      openSettings: () => setSettingsOpen(true),
      previousRepo: () => step(-1),
      nextRepo: () => step(1),
      toggleSplit: () => {
        if (!repo) return;
        void toggleSplit(repo);
        setTab("terminal");
      },
      quickOpen: () => repo && setQuickOpenShown(true),
      searchFiles: () => {
        if (!repo) return;
        // The search view lives in the left sidebar: show it, then ask it to open on search.
        useLayout.setState({ left: true });
        requestSearch();
      },
    };
  }, [repo, setActive, toggle]);
  useShortcuts(shortcuts);

  return (
    <div className="flex h-full flex-col">
      <RepoBar
        onClose={closeRepo}
        actions={
          <>
            <BarButton label="Files sidebar" hint="⌘B" pressed={showLeft} onClick={() => toggle("left")}>
              {showLeft ? <PanelLeftIcon className="size-4" /> : <PanelLeftDashedIcon className="size-4" />}
            </BarButton>
            <BarButton label="Sessions sidebar" hint="⇧⌘B" pressed={showRight} onClick={() => toggle("right")}>
              {showRight ? <PanelRightIcon className="size-4" /> : <PanelRightDashedIcon className="size-4" />}
            </BarButton>
            <BarButton label="Settings" hint="⌘," onClick={() => setSettingsOpen(true)}>
              <SettingsIcon className="size-4" />
            </BarButton>
          </>
        }
      />
      {!repo ? (
        <EmptyState />
      ) : (
        <div className="flex min-h-0 flex-1" style={{ "--repo": `oklch(0.78 0.13 ${repo.hue})` } as React.CSSProperties}>
          {/*
            A hidden sidebar keeps its state (open folders, expanded chats), but
            Activity stops its effects: no polling or listeners until it shows again.
          */}
          <Activity mode={showLeft ? "visible" : "hidden"}>
            <aside className="relative flex shrink-0 flex-col border-r bg-panel" style={{ width: left.width }}>
              {repos.map((r) => (
                <FileExplorer key={r.id} repo={r} active={r.id === repo.id} entryChanges={entryChanges} />
              ))}
              <ResizeHandle onPointerDown={left.onPointerDown} className="-right-[3px]" />
            </aside>
          </Activity>

          <main className="flex min-w-0 flex-1 flex-col">
            <CenterTabs repo={repo} tab={view} onChange={setTab} />
            <div className="relative min-h-0 flex-1">
              <div className={cn("absolute inset-0", view !== "terminal" && "invisible")}>
                <TerminalHost
                  repo={repo}
                  visible={view === "terminal"}
                  onFilesDropped={(paths) => {
                    // The tab only changes what the File row lists: if the File view was the last one
                    // chosen, with no file open, adding a tab would bring it forward. Keep the terminal.
                    setTab("terminal");
                    void openDropped(repo, paths, false);
                  }}
                />
              </div>
              {fileTabUsed && (
                // data-file-view: where a file dropped from Finder opens (see useFileViewDrop).
                <div data-file-view className={cn("absolute inset-0", view !== "file" && "invisible")}>
                  <Suspense fallback={null}>
                    <FileTab repo={repo} visible={view === "file"} />
                  </Suspense>
                  {fileViewDropping && <div className="pointer-events-none absolute inset-0 z-30 bg-repo/5 ring-2 ring-repo/60 ring-inset" />}
                </div>
              )}
            </div>
          </main>

          <Activity mode={showRight ? "visible" : "hidden"}>
            <aside className="relative flex shrink-0 flex-col border-l bg-panel" style={{ width: right.width }}>
              <ResizeHandle onPointerDown={right.onPointerDown} className="-left-[3px]" />
              <SessionList repo={repo} onSelect={() => setTab("terminal")} />
              <ErrorBoundary key={repo.path} area="Chat history">
                <ChatHistory cwd={repo.path} />
              </ErrorBoundary>
            </aside>
          </Activity>
        </div>
      )}
      <StatusBar repo={repo} showFile={view === "file"} />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
      <QuickOpen repo={repo ?? null} open={quickOpenShown} onOpenChange={setQuickOpenShown} />
    </div>
  );
}
