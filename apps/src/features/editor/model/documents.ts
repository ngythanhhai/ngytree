import { fileStamp, isAtOrUnder, movedPath, readFile, readHeadFile, useDocs, writeFile, type FileContent, type FileStamp } from "@/entities/file";
import { refreshGit, useRepos } from "@/entities/repo";
import { errorMessage, isNgyError, logWrite } from "@/shared/api";
import { basename, toast } from "@/shared/lib";
import { monaco } from "./monaco";

type Model = ReturnType<typeof monaco.editor.createModel>;

interface Doc {
  root: string;
  model: Model;
  /** The model version that matches what is on disk. */
  savedVersion: number;
  encoding: string;
  bom: boolean;
  lossy: boolean;
  /** The file's stamp when it was last read or saved; null when unknown. */
  stamp: FileStamp | null;
}

/** One Monaco model per open file, so edits survive switching files. */
const docs = new Map<string, Doc>();
const heads = new Map<string, Model>();

export const getModel = (path: string): Model | undefined => docs.get(path)?.model;

/**
 * Editors that show models register here. A model must be taken out of every editor
 * before it is disposed: Monaco's diff editor throws if one disappears under it.
 */
const releaseHandlers = new Set<(model: Model) => void>();
export function onModelRelease(handler: (model: Model) => void): () => void {
  releaseHandlers.add(handler);
  return () => releaseHandlers.delete(handler);
}

function disposeModel(model: Model) {
  for (const release of releaseHandlers) release(model);
  model.dispose();
}

/** Latest read started per file, so a slow read cannot overwrite a newer one. */
const requests = new Map<string, number>();
/** Latest read finished per file. Differs from `requests` while a read is in flight. */
const settled = new Map<string, number>();
/** Bumped when a file closes, so a committed copy still loading is not kept for it. */
const closings = new Map<string, number>();

const isDirty = (doc: Doc) => doc.model.getAlternativeVersionId() !== doc.savedVersion;
const sameStamp = (a: FileStamp | null, b: FileStamp | null) => !!a && !!b && a.size === b.size && a.modified === b.modified;
type Text = Extract<FileContent, { kind: "text" }>;
const stampOf = (content: Text): FileStamp | null =>
  content.modified === undefined ? null : { size: content.size, modified: content.modified };

const eolName = (model: Model) => (model.getEOL() === "\r\n" ? "CRLF" : "LF");

function syncDirty(path: string) {
  const doc = docs.get(path);
  if (!doc) return;
  const dirty = doc.model.getAlternativeVersionId() !== doc.savedVersion;
  if (useDocs.getState().docs[path]?.dirty !== dirty) useDocs.getState().patch(path, { root: doc.root, dirty });
}

/**
 * Replaces the model's text by editing only the part that differs, as one undo
 * step. Unlike `setValue`, the cursor, selection and scroll position stay where
 * they are when the change is elsewhere, and undo history survives.
 */
function replaceChanged(model: Model, text: string) {
  const old = model.getValue();
  if (old === text) return;
  let start = 0;
  while (start < old.length && start < text.length && old[start] === text[start]) start++;
  let endOld = old.length;
  let endNew = text.length;
  while (endOld > start && endNew > start && old[endOld - 1] === text[endNew - 1]) {
    endOld--;
    endNew--;
  }
  const from = model.getPositionAt(start);
  const to = model.getPositionAt(endOld);
  const range = { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column };
  model.pushStackElement();
  model.pushEditOperations([], [{ range, text: text.slice(start, endNew) }], () => null);
  model.pushStackElement();
}

/**
 * Puts read text into the file's model. `inPlace` keeps the view where it is
 * (a change picked up from disk); otherwise the text is replaced outright (a
 * reopen, where the encoding may differ).
 */
function apply(root: string, path: string, content: Text, inPlace = false) {
  let doc = docs.get(path);
  if (doc) {
    if (inPlace) replaceChanged(doc.model, content.text);
    else doc.model.setValue(content.text);
  } else {
    const model = monaco.editor.createModel(content.text, undefined, monaco.Uri.file(path));
    model.onDidChangeContent(() => syncDirty(path));
    doc = { root, model, savedVersion: 0, encoding: content.encoding, bom: content.bom, lossy: content.lossy, stamp: null };
    docs.set(path, doc);
  }
  doc.encoding = content.encoding;
  doc.bom = content.bom;
  doc.lossy = content.lossy;
  doc.stamp = stampOf(content);
  doc.savedVersion = doc.model.getAlternativeVersionId();
  useDocs.getState().patch(path, {
    root,
    status: "ready",
    error: undefined,
    size: content.size,
    encoding: content.encoding,
    bom: content.bom,
    detected: content.detected,
    lossy: content.lossy,
    dirty: false,
    changedOnDisk: false,
    eol: eolName(doc.model),
    language: doc.model.getLanguageId(),
  });
}

function drop(path: string) {
  const doc = docs.get(path);
  docs.delete(path);
  if (doc) disposeModel(doc.model);
}

/** Opening a file longer than this is written to the app log, with where the time went. */
const SLOW_OPEN_MS = 300;

function logIfSlow(path: string, size: number, readMs: number, modelMs: number) {
  const total = readMs + modelMs;
  if (total > SLOW_OPEN_MS) {
    logWrite(
      "info",
      `Opened ${path} (${size} bytes) in ${Math.round(total)}ms: read ${Math.round(readMs)}ms, editor model ${Math.round(modelMs)}ms`,
    );
  }
}

/** Shows a file that is binary or too large as that: its editor model goes, so does the old text. */
function showNotText(root: string, path: string, content: Exclude<FileContent, Text>, encoding: string | undefined) {
  drop(path);
  useDocs.getState().patch(path, {
    root,
    lossy: false,
    error: undefined,
    status: content.kind,
    size: content.size,
    encoding,
    bom: undefined,
    detected: undefined,
    eol: undefined,
    language: undefined,
    dirty: false,
  });
}

/**
 * Loads `path` into an editor model. Does nothing when it is already open,
 * unless `encoding` or `force` asks for a fresh read from disk.
 */
export async function loadDocument(root: string, path: string, opts: { encoding?: string; force?: boolean } = {}) {
  const patch = useDocs.getState().patch;
  if (docs.has(path) && !opts.encoding && !opts.force) return;
  const request = (requests.get(path) ?? 0) + 1;
  requests.set(path, request);
  if (!docs.has(path)) patch(path, { root, status: "loading", dirty: false });
  // Whatever the previous read said about this file no longer applies.
  const cleared = { root, lossy: false, error: undefined };
  const started = performance.now();
  try {
    const content = await readFile(root, path, opts.encoding);
    if (requests.get(path) !== request) return;
    if (content.kind === "text") {
      const read = performance.now();
      apply(root, path, content);
      logIfSlow(path, content.size, read - started, performance.now() - read);
      return;
    }
    showNotText(root, path, content, opts.encoding);
  } catch (e) {
    if (requests.get(path) !== request) return;
    patch(path, { ...cleared, status: "error", error: errorMessage(e) });
  } finally {
    if (requests.get(path) === request) settled.set(path, request);
  }
}

/** Forgets an open file: its editor model, unsaved edits included, and its committed copy. */
export function closeDocument(path: string) {
  requests.delete(path);
  settled.delete(path);
  closings.set(path, (closings.get(path) ?? 0) + 1);
  drop(path);
  const head = heads.get(path);
  heads.delete(path);
  if (head) disposeModel(head);
  useDocs.getState().drop(path);
}

/** Makes a read of `path` still in flight land nowhere. */
function forgetReads(path: string) {
  const next = (requests.get(path) ?? 0) + 1;
  requests.set(path, next);
  settled.set(path, next);
  closings.set(path, (closings.get(path) ?? 0) + 1);
  const head = heads.get(path);
  heads.delete(path);
  if (head) disposeModel(head);
}

/**
 * Follows a rename on disk: the open file `from`, or every open file inside
 * the folder `from`, moves under `to` with its text, unsaved edits included.
 * A Monaco model cannot change its path, so each gets a new model; undo
 * history starts over. Files not loaded as text are dropped and reload.
 */
export function renameDocuments(from: string, to: string) {
  // Same path (a name that differed only by spaces): moving would drop the models it keeps.
  if (from === to) return;
  const paths = new Set([...docs.keys(), ...Object.keys(useDocs.getState().docs)]);
  for (const old of paths) {
    if (!isAtOrUnder(old, from)) continue;
    const next = movedPath(old, from, to);
    const doc = docs.get(old);
    const meta = useDocs.getState().docs[old];
    forgetReads(old);
    forgetReads(next);
    drop(next);
    useDocs.getState().drop(next);
    docs.delete(old);
    useDocs.getState().drop(old);
    if (!doc) continue;
    const dirty = isDirty(doc);
    const model = monaco.editor.createModel(doc.model.getValue(), undefined, monaco.Uri.file(next));
    model.onDidChangeContent(() => syncDirty(next));
    disposeModel(doc.model);
    // An edited file stays edited until saved under its new name.
    docs.set(next, { ...doc, model, savedVersion: dirty ? -1 : model.getAlternativeVersionId() });
    useDocs.getState().patch(next, {
      ...meta,
      root: doc.root,
      status: "ready",
      dirty,
      eol: eolName(model),
      language: model.getLanguageId(),
    });
  }
}

const refreshing = new Set<string>();

function markChangedOnDisk(path: string, doc: Doc) {
  // Polling finds the same change again and again; only the first one re-renders.
  if (!useDocs.getState().docs[path]?.changedOnDisk) useDocs.getState().patch(path, { root: doc.root, changedOnDisk: true });
}

/**
 * Picks up a change made on disk by someone else, such as an agent. A clean
 * file is re-read; a file with unsaved edits is only marked `changedOnDisk`, so
 * the user decides which copy wins. Cheap when nothing changed: it compares
 * the file's stamp first and reads only when that differs.
 */
export async function refreshDocument(path: string): Promise<void> {
  const doc = docs.get(path);
  // A read in flight (opening, or reopening with another encoding) will bring fresh text anyway.
  if (!doc || refreshing.has(path) || requests.get(path) !== settled.get(path)) return;
  const request = requests.get(path);
  // Only act if nothing replaced or reloaded the file in the meantime.
  const current = () => docs.get(path) === doc && requests.get(path) === request;
  refreshing.add(path);
  try {
    const stamp = await fileStamp(doc.root, path);
    // A file that is gone keeps what is on screen; git shows it as deleted.
    if (!stamp || !current() || sameStamp(stamp, doc.stamp)) return;
    if (isDirty(doc)) {
      markChangedOnDisk(path, doc);
      return;
    }
    const content = await readFile(doc.root, path, doc.encoding);
    if (!current()) return;
    // Edits made while the read was in flight win.
    if (isDirty(doc)) {
      markChangedOnDisk(path, doc);
      return;
    }
    if (content.kind !== "text") {
      // Now binary or too large: show it as that, instead of the old text and a read on every check.
      showNotText(doc.root, path, content, doc.encoding);
      return;
    }
    const same = content.text.replace(/\r\n/g, "\n") === doc.model.getValue().replace(/\r\n/g, "\n");
    if (same) {
      doc.stamp = stampOf(content);
      // Nothing is left to decide, such as after undoing back to the disk copy.
      if (useDocs.getState().docs[path]?.changedOnDisk) useDocs.getState().patch(path, { root: doc.root, changedOnDisk: false });
    } else {
      apply(doc.root, path, content, true);
    }
  } catch {
    /* the file may be mid-save or gone; keep what is on screen */
  } finally {
    refreshing.delete(path);
  }
}

/** Checks every open file for changes made on disk. */
export function refreshAllDocuments(): void {
  for (const path of docs.keys()) void refreshDocument(path);
}

/** Keeps the unsaved edits of a file that changed on disk: the next save overwrites the disk copy. */
export async function keepMine(path: string): Promise<void> {
  const doc = docs.get(path);
  if (!doc) return;
  try {
    doc.stamp = await fileStamp(doc.root, path);
  } catch {
    doc.stamp = null;
  }
  useDocs.getState().patch(path, { root: doc.root, changedOnDisk: false });
}

/** Saves run one after another per file, so an older write can never land last. */
const saving = new Map<string, Promise<boolean>>();

/**
 * Writes the editor's text to disk. Refuses when the file changed on disk since
 * it was read, and marks it `changedOnDisk` instead; `keepMine` then lets the
 * next save overwrite it.
 */
export function saveDocument(path: string): Promise<boolean> {
  const next = (saving.get(path) ?? Promise.resolve(true)).then(() => writeDocument(path));
  saving.set(path, next);
  void next.finally(() => {
    if (saving.get(path) === next) saving.delete(path);
  });
  return next;
}

async function writeDocument(path: string): Promise<boolean> {
  const doc = docs.get(path);
  if (!doc) return false;
  if (doc.lossy) {
    toast.error(`${basename(path)} has bytes that are not valid ${doc.encoding}. Reopen it with another encoding first.`);
    return false;
  }
  const version = doc.model.getAlternativeVersionId();
  try {
    doc.stamp = await writeFile(doc.root, path, doc.model.getValue(), doc.encoding, doc.bom, doc.stamp);
    doc.savedVersion = version;
    useDocs.getState().patch(path, { root: doc.root, changedOnDisk: false });
    syncDirty(path);
    // The status of the open repo the file is in, which may not be the repo it is a tab of: a file dropped
    // in from outside every open repo has none to refresh.
    const owner = useRepos.getState().repos.find((r) => isAtOrUnder(doc.root, r.path));
    if (owner) void refreshGit(owner.path);
    return true;
  } catch (e) {
    if (isNgyError(e) && e.kind === "conflict") {
      markChangedOnDisk(path, doc);
      toast.error(`${basename(path)} changed on disk. Pick which version to keep.`);
    } else {
      toast.error(`Could not save ${basename(path)}: ${errorMessage(e)}`);
    }
    return false;
  }
}

/**
 * The `HEAD` version of `path` as a model for the diff view's left side.
 * `null` when the file has no `HEAD` version.
 */
export async function loadHead(root: string, path: string, languageFrom?: Model): Promise<Model | null> {
  const encoding = docs.get(path)?.encoding;
  const closing = closings.get(path);
  let content: FileContent | null;
  try {
    content = await readHeadFile(root, path, encoding);
  } catch (e) {
    toast.error(`Could not read the committed version: ${errorMessage(e)}`);
    content = null;
  }
  // The tab closed while the read was in flight: keep no model for it.
  if (closings.get(path) !== closing) return null;
  if (!content || content.kind !== "text") {
    const stale = heads.get(path);
    heads.delete(path);
    if (stale) disposeModel(stale);
    return null;
  }
  const existing = heads.get(path);
  if (existing) {
    if (existing.getValue() !== content.text) existing.setValue(content.text);
    return existing;
  }
  const model = monaco.editor.createModel(
    content.text,
    languageFrom?.getLanguageId(),
    monaco.Uri.from({ scheme: "head", path }),
  );
  heads.set(path, model);
  return model;
}

/** An empty read-only stand-in for the right side when a file was deleted. */
let deletedModel: Model | null = null;
export function getDeletedModel(): Model {
  deletedModel ??= monaco.editor.createModel("", "plaintext", monaco.Uri.from({ scheme: "deleted", path: "/" }));
  return deletedModel;
}
