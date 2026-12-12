import { useEffect, useMemo, useRef, useState } from "react";
import { DiffIcon, FileTextIcon, ImageIcon, ReplaceIcon, SaveIcon, SearchIcon, TriangleAlertIcon } from "lucide-react";
import { isTextMedia, mediaKind, rootFor, useDocs, useSelection } from "@/entities/file";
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
import { MenuLabel } from "@/shared/ui/menu-label";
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
import { formatSize } from "../lib/format";
import { DISK_CHECK_MS } from "../model/disk-check";
import { viewsFor, type FileView } from "../model/views";
import { EncodingSelect } from "./EncodingSelect";
import { MediaView } from "./MediaView";
import { Message } from "./Message";
import { MonacoSurface, type SurfaceHandle } from "./MonacoSurface";

type Model = NonNullable<ReturnType<typeof getModel>>;

const VIEW_BUTTONS = {
  preview: ["Preview", ImageIcon],
  diff: ["Diff", DiffIcon],
  editor: ["Editor", FileTextIcon],
} as const;

/**
 * The File tab: the file picked in the explorer, as a plain editor, or as a diff
 * against HEAD when git reports it changed. Find and replace come from Monaco.
 * Images, videos and audio files show as such; an SVG can switch to the editor.
 */
export default function FileTab({ repo, visible }: { repo: Repo; visible: boolean }) {
  const selected = useSelection((s) => s.byRoot[repo.path]);
  const path = selected?.path;
  // A file from outside the repo is read and saved through its own folder.
  const root = path ? rootFor(repo.path, path) : repo.path;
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
  // A deleted file with unsaved edits keeps its editor, so the edits stay in reach and savable.
  const deleted = change?.kind === "deleted" && meta?.dirty !== true;
  const media = path ? mediaKind(path) : null;
  // Unsaved edits keep the editor reachable, as for a text file renamed to an image's name.
  const views = viewsFor({ media: media !== null, text: (path ? isTextMedia(path) : false) || meta?.dirty === true, canDiff, deleted });
  const [override, setOverride] = useState<{ path: string; view: FileView } | null>(null);
  const requested: FileView = override && override.path === path && views.includes(override.view) ? override.view : views[0];
  const preview = requested === "preview";
  // The header slot a media view puts its details and controls in.
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);

  // The committed version belongs to one file; never show it next to another file's text.
  const [head, setHead] = useState<{ path: string; model: Model | null } | null>(null);
  const headReady = head !== null && head.path === path;
  const original = headReady ? head.model : null;
  // A renamed or conflicted file may have no committed text at this path: show it plainly.
  const mode: "diff" | "editor" = requested === "diff" && (deleted || !headReady || original) ? "diff" : "editor";
  const [pendingEncoding, setPendingEncoding] = useState<string | null>(null);

  // Load the file when it is picked. A file that was already open may have
  // changed on disk while its tab was in the background: check it on showing.
  // A preview reads the file itself; the editor loads it once the user switches.
  useEffect(() => {
    if (path && !deleted && visible && !preview) void loadDocument(root, path).then(() => refreshDocument(path));
  }, [path, deleted, root, visible, preview]);

  // Fetch the committed version while diffing; refetch when the encoding changes.
  const changeKey = change ? `${change.kind}:${change.staged}` : "";
  useEffect(() => {
    let live = true;
    if (!path || requested !== "diff") {
      setHead(null);
      return;
    }
    void loadHead(root, path, getModel(path)).then((model) => live && setHead({ path, model }));
    return () => {
      live = false;
    };
  }, [path, requested, root, changeKey, meta?.encoding, meta?.status]);

  // Pick up edits made outside the app: every open file when the window regains
  // focus, and the file on screen every few seconds (agents edit while the app has focus).
  useEffect(() => {
    window.addEventListener("focus", refreshAllDocuments);
    return () => window.removeEventListener("focus", refreshAllDocuments);
  }, []);
  useEffect(() => {
    if (!path || deleted || !visible || preview) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refreshDocument(path);
    }, DISK_CHECK_MS);
    return () => clearInterval(timer);
  }, [path, deleted, visible, preview]);

  // Cmd+F, Cmd+Option+F and Cmd+S are Monaco's own, but they only fire inside the editor.
  // Focus the editor when the tab opens so they work straight away.
  useEffect(() => {
    if (visible && meta?.status === "ready" && !preview) surface.current?.focus();
  }, [visible, path, meta?.status, selected?.seq, preview]);

  // A search hit asks for a place in the file: go there once, when the text is on screen.
  const revealed = useRef<number | null>(null);
  const reveal = selected?.reveal;
  useEffect(() => {
    if (!selected || !reveal || !visible || preview || meta?.status !== "ready" || selected.seq === revealed.current) return;
    // Counts as done only once the editor took it; the effect runs again when anything it reads changes.
    if (surface.current?.reveal(reveal.line, reveal.column)) revealed.current = selected.seq;
  }, [selected, reveal, visible, preview, meta?.status, mode]);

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
  const ready = !preview && (deleted || meta?.status === "ready");
  const readOnly = deleted || meta?.lossy === true;
  const badge = change ? badgeFor(change.kind) : null;
  const save = () => {
    // A deleted file has no document; saving here would bring it back.
    if (!deleted) void saveDocument(path);
  };
  const relDir = dirname(relativeTo(repo.path, path));
  const reopen = (encoding: string) => (meta?.dirty ? setPendingEncoding(encoding) : void loadDocument(root, path, { encoding }));

  return (
    <div className="absolute inset-0 flex flex-col bg-background">
      <div className="flex h-10 shrink-0 items-center gap-3 border-b px-3">
        <div className="flex min-w-0 flex-1 items-baseline gap-2" title={path}>
          <span className="shrink-0 font-medium">{basename(path)}</span>
          {meta?.dirty && <span className="size-2 shrink-0 translate-y-px self-center rounded-full bg-modified" title="Unsaved changes" />}
          {badge && <span className={cn("shrink-0 text-[0.71875rem]", badge.tone)}>{badge.label}</span>}
          {relDir && <span className="min-w-0 truncate text-[0.71875rem] text-dim">{relDir}</span>}
        </div>

        {views.length > 1 && (
          <div role="group" aria-label="View" className="flex rounded-md bg-muted p-0.5">
            {views.map((value) => {
              const [label, Icon] = VIEW_BUTTONS[value];
              const pressed = preview ? value === "preview" : value === mode;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={pressed}
                  title={label}
                  aria-label={label}
                  onClick={() => setOverride({ path, view: value })}
                  className={cn(
                    "flex h-6 items-center gap-1.5 rounded-[5px] px-2 text-[0.75rem]",
                    pressed ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <MenuLabel icon={Icon} label={label} showBoth />
                </button>
              );
            })}
          </div>
        )}

        {preview && <div ref={setToolbar} className="flex shrink-0 items-center" />}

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

        {(ready || (!preview && meta?.status === "binary")) && !deleted && (
          <EncodingSelect value={meta?.encoding} detected={meta?.detected ?? false} onChange={reopen} />
        )}

        {ready && !deleted && (
          <Button size="sm" disabled={!meta?.dirty || readOnly} onClick={save} title="Save (⌘S)">
            <SaveIcon /> Save
          </Button>
        )}
      </div>

      {meta?.changedOnDisk && !deleted && !preview && (
        <div className="flex items-center gap-2 border-b border-modified/30 bg-modified/10 px-3 py-1.5 text-[0.78125rem] text-modified">
          <TriangleAlertIcon className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">{basename(path)} changed on disk while you had unsaved edits.</span>
          <Button size="xs" variant="outline" onClick={() => void loadDocument(root, path, { encoding: meta.encoding, force: true })}>
            Discard mine and reload
          </Button>
          <Button size="xs" variant="outline" onClick={() => void keepMine(path)} title="The next save overwrites the copy on disk">
            Keep mine
          </Button>
        </div>
      )}

      {meta?.lossy && !preview && (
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
          onCursor={(line, column) => meta && useDocs.getState().patch(path, { root, line, column })}
          ref={surface}
        />
        {preview && media && (
          <MediaView
            key={path}
            root={root}
            path={path}
            kind={media}
            deleted={deleted}
            dirty={meta?.dirty ?? false}
            visible={visible}
            focusKey={selected.seq}
            toolbar={toolbar}
          />
        )}
        {!preview && !deleted && meta?.status === "loading" && <Message title="Opening…" />}
        {!preview && !deleted && meta?.status === "error" && (
          <Message title="Could not open this file">
            <p>{meta.error}</p>
            <Button className="mt-3" size="sm" variant="outline" onClick={() => void loadDocument(root, path, { force: true })}>
              Try again
            </Button>
          </Message>
        )}
        {!preview && meta?.status === "binary" && (
          <Message title="This looks like a binary file">
            <p>
              {formatSize(meta.size)} with null bytes. If it is text in an unusual encoding, such as UTF-16 without a byte order mark,
              reopen it with that encoding above.
            </p>
          </Message>
        )}
        {!preview && meta?.status === "too_large" && (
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
                if (pendingEncoding) void loadDocument(root, path, { encoding: pendingEncoding });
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
