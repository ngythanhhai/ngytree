import { useEffect, useMemo, useRef, useState } from "react";
import { DiffIcon, FileTextIcon, ReplaceIcon, SaveIcon, SearchIcon, TriangleAlertIcon } from "lucide-react";
import { useDocs, useSelection } from "@/entities/file";
import { badgeFor, useGitStatus, type Repo } from "@/entities/repo";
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
import { Button } from "@/shared/ui/button";
import {
  getDeletedModel,
  getModel,
  keepMine,
  loadDocument,
  loadHead,
  refreshAllDocuments,
  refreshDocument,
  saveDocument,
} from "../model/documents";
import { EncodingSelect } from "./EncodingSelect";
import { MonacoSurface, type SurfaceHandle } from "./MonacoSurface";

type Model = NonNullable<ReturnType<typeof getModel>>;

function Message({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-8 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="max-w-md text-[0.78125rem] text-muted-foreground select-text">{children}</div>}
    </div>
  );
}

/** How often the file on screen is checked for changes made on disk, such as by an agent. */
const DISK_CHECK_MS = 3000;

const formatSize = (bytes?: number) =>
  bytes === undefined ? "" : bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * The File tab: the file picked in the explorer, as a plain editor, or as a diff
 * against HEAD when git reports it changed. Find and replace come from Monaco.
 */
export default function FileTab({ repo, visible }: { repo: Repo; visible: boolean }) {
  const selected = useSelection((s) => s.byRoot[repo.path]);
  const path = selected?.path;
  const meta = useDocs((s) => (path ? s.docs[path] : undefined));
  const status = useGitStatus(repo.path);
  const surface = useRef<SurfaceHandle>(null);

  const change = useMemo(() => {
    if (!path) return undefined;
    const rel = relativeTo(repo.path, path);
    return status?.entries.find((e) => e.path === rel);
  }, [path, repo.path, status]);

  // Added and untracked files have no HEAD version, so there is nothing to diff against.
  const canDiff = change !== undefined && ["modified", "renamed", "conflicted", "deleted"].includes(change.kind);
  const deleted = change?.kind === "deleted";
  const [override, setOverride] = useState<{ path: string; mode: "diff" | "editor" } | null>(null);
  const requested: "diff" | "editor" = !canDiff ? "editor" : override && override.path === path ? override.mode : "diff";

  // The committed version belongs to one file; never show it next to another file's text.
  const [head, setHead] = useState<{ path: string; model: Model | null } | null>(null);
  const headReady = head !== null && head.path === path;
  const original = headReady ? head.model : null;
  // A renamed or conflicted file may have no committed text at this path: show it plainly.
  const mode: "diff" | "editor" = requested === "diff" && !deleted && headReady && !original ? "editor" : requested;
  const [pendingEncoding, setPendingEncoding] = useState<string | null>(null);

  // Load the file when it is picked. A file that was already open may have
  // changed on disk while its tab was in the background: check it on showing.
  useEffect(() => {
    if (path && !deleted && visible) void loadDocument(repo.path, path).then(() => refreshDocument(path));
  }, [path, deleted, repo.path, visible]);

  // Fetch the committed version while diffing; refetch when the encoding changes.
  const changeKey = change ? `${change.kind}:${change.staged}` : "";
  useEffect(() => {
    let live = true;
    if (!path || requested !== "diff") {
      setHead(null);
      return;
    }
    void loadHead(repo.path, path, getModel(path)).then((model) => live && setHead({ path, model }));
    return () => {
      live = false;
    };
  }, [path, requested, repo.path, changeKey, meta?.encoding, meta?.status]);

  // Pick up edits made outside the app: every open file when the window regains
  // focus, and the file on screen every few seconds (agents edit while the app has focus).
  useEffect(() => {
    window.addEventListener("focus", refreshAllDocuments);
    return () => window.removeEventListener("focus", refreshAllDocuments);
  }, []);
  useEffect(() => {
    if (!path || deleted || !visible) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refreshDocument(path);
    }, DISK_CHECK_MS);
    return () => clearInterval(timer);
  }, [path, deleted, visible]);

  // Cmd+F, Cmd+Option+F and Cmd+S are Monaco's own, but they only fire inside the editor.
  // Focus the editor when the tab opens so they work straight away.
  useEffect(() => {
    if (visible && meta?.status === "ready") surface.current?.focus();
  }, [visible, path, meta?.status, selected?.seq]);

  if (!path || !selected) {
    return (
      <div className="absolute inset-0 grid place-items-center text-center text-muted-foreground">
        <div>
          <FileTextIcon className="mx-auto mb-3 size-8 text-dim" />
          <p>Pick a file in the explorer to open it here.</p>
          <p className="mt-1 text-[0.75rem] text-dim">Changed files open as a diff against HEAD.</p>
        </div>
      </div>
    );
  }

  const model = deleted ? getDeletedModel() : (getModel(path) ?? null);
  const ready = deleted || meta?.status === "ready";
  const readOnly = deleted || meta?.lossy === true;
  const badge = change ? badgeFor(change.kind) : null;
  const save = () => {
    // A deleted file has no document; saving here would bring it back.
    if (!deleted) void saveDocument(path);
  };
  const relDir = dirname(relativeTo(repo.path, path));
  const reopen = (encoding: string) => (meta?.dirty ? setPendingEncoding(encoding) : void loadDocument(repo.path, path, { encoding }));

  return (
    <div className="absolute inset-0 flex flex-col bg-background">
      <div className="flex h-10 shrink-0 items-center gap-3 border-b px-3">
        <div className="flex min-w-0 flex-1 items-baseline gap-2" title={path}>
          <span className="shrink-0 font-medium">{basename(path)}</span>
          {meta?.dirty && <span className="size-2 shrink-0 translate-y-px self-center rounded-full bg-modified" title="Unsaved changes" />}
          {badge && <span className={cn("shrink-0 text-[0.71875rem]", badge.tone)}>{badge.label}</span>}
          {relDir && <span className="min-w-0 truncate text-[0.71875rem] text-dim">{relDir}</span>}
        </div>

        {canDiff && !deleted && (
          <div role="group" aria-label="View" className="flex rounded-md bg-muted p-0.5">
            {(
              [
                ["diff", "Diff", DiffIcon],
                ["editor", "Editor", FileTextIcon],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setOverride({ path, mode: value })}
                className={cn(
                  "flex h-6 items-center gap-1.5 rounded-[5px] px-2 text-[0.75rem]",
                  mode === value ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" />
                {label}
              </button>
            ))}
          </div>
        )}

        {ready && !deleted && (
          <div className="flex items-center">
            <Button variant="ghost" size="icon-sm" title="Find (⌘F). Supports regex" aria-label="Find" onClick={() => surface.current?.find()}>
              <SearchIcon />
            </Button>
            <Button variant="ghost" size="icon-sm" title="Replace (⌥⌘F). Supports regex" aria-label="Replace" onClick={() => surface.current?.replace()}>
              <ReplaceIcon />
            </Button>
          </div>
        )}

        {(ready || meta?.status === "binary") && !deleted && (
          <EncodingSelect value={meta?.encoding} detected={meta?.detected ?? false} onChange={reopen} />
        )}

        {ready && !deleted && (
          <Button size="sm" disabled={!meta?.dirty || readOnly} onClick={save} title="Save (⌘S)">
            <SaveIcon /> Save
          </Button>
        )}
      </div>

      {meta?.changedOnDisk && !deleted && (
        <div className="flex items-center gap-2 border-b border-modified/30 bg-modified/10 px-3 py-1.5 text-[0.78125rem] text-modified">
          <TriangleAlertIcon className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">{basename(path)} changed on disk while you had unsaved edits.</span>
          <Button size="xs" variant="outline" onClick={() => void loadDocument(repo.path, path, { encoding: meta.encoding, force: true })}>
            Discard mine and reload
          </Button>
          <Button size="xs" variant="outline" onClick={() => void keepMine(path)} title="The next save overwrites the copy on disk">
            Keep mine
          </Button>
        </div>
      )}

      {meta?.lossy && (
        <div className="flex items-center gap-2 border-b border-modified/30 bg-modified/10 px-3 py-1.5 text-[0.78125rem] text-modified">
          <TriangleAlertIcon className="size-4 shrink-0" />
          Some bytes are not valid {meta.encoding}. The file is read-only. Pick another encoding above.
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        <MonacoSurface
          mode={mode}
          model={ready ? model : null}
          original={mode === "diff" ? original : null}
          readOnly={readOnly}
          onSave={save}
          onCursor={(line, column) => meta && useDocs.getState().patch(path, { root: repo.path, line, column })}
          ref={surface}
        />
        {!deleted && meta?.status === "loading" && <Message title="Opening…" />}
        {!deleted && meta?.status === "error" && (
          <Message title="Could not open this file">
            <p>{meta.error}</p>
            <Button className="mt-3" size="sm" variant="outline" onClick={() => void loadDocument(repo.path, path, { force: true })}>
              Try again
            </Button>
          </Message>
        )}
        {meta?.status === "binary" && (
          <Message title="This looks like a binary file">
            <p>
              {formatSize(meta.size)} with null bytes. If it is text in an unusual encoding, such as UTF-16 without a byte order mark,
              reopen it with that encoding above.
            </p>
          </Message>
        )}
        {meta?.status === "too_large" && (
          <Message title="This file is too large to edit here">
            <p>{formatSize(meta.size)}. Files over 10 MB are not opened as text.</p>
          </Message>
        )}
        {mode === "diff" && !headReady && <Message title="Loading changes…" />}
        {deleted && headReady && !original && <Message title="Deleted, and there is no committed copy to show" />}
      </div>

      <AlertDialog open={pendingEncoding !== null} onOpenChange={(open) => !open && setPendingEncoding(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reopen as {pendingEncoding}?</AlertDialogTitle>
            <AlertDialogDescription>
              {basename(path)} has unsaved changes. Reopening reads the file from disk again and drops them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingEncoding) void loadDocument(repo.path, path, { encoding: pendingEncoding });
                setPendingEncoding(null);
              }}
            >
              Reopen and discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
