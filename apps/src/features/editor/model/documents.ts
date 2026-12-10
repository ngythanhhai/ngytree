import { readFile, readHeadFile, useDocs, writeFile, type FileContent } from "@/entities/file";
import { refreshGit } from "@/entities/repo";
import { errorMessage, logWrite } from "@/shared/api";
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

/** Latest request per file, so a slow read cannot overwrite a newer one. */
const requests = new Map<string, number>();

const eolName = (model: Model) => (model.getEOL() === "\r\n" ? "CRLF" : "LF");

function syncDirty(path: string) {
  const doc = docs.get(path);
  if (!doc) return;
  const dirty = doc.model.getAlternativeVersionId() !== doc.savedVersion;
  if (useDocs.getState().docs[path]?.dirty !== dirty) useDocs.getState().patch(path, { root: doc.root, dirty });
}

function apply(root: string, path: string, content: Extract<FileContent, { kind: "text" }>) {
  let doc = docs.get(path);
  if (doc) {
    doc.model.setValue(content.text);
  } else {
    const model = monaco.editor.createModel(content.text, undefined, monaco.Uri.file(path));
    model.onDidChangeContent(() => syncDirty(path));
    doc = { root, model, savedVersion: 0, encoding: content.encoding, bom: content.bom, lossy: content.lossy };
    docs.set(path, doc);
  }
  doc.encoding = content.encoding;
  doc.bom = content.bom;
  doc.lossy = content.lossy;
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
    drop(path);
    patch(path, {
      ...cleared,
      status: content.kind,
      size: content.size,
      encoding: opts.encoding,
      bom: undefined,
      detected: undefined,
      eol: undefined,
      language: undefined,
      dirty: false,
    });
  } catch (e) {
    if (requests.get(path) !== request) return;
    patch(path, { ...cleared, status: "error", error: errorMessage(e) });
  }
}

/** Forgets an open file: its editor model, unsaved edits included, and its committed copy. */
export function closeDocument(path: string) {
  requests.delete(path);
  drop(path);
  const head = heads.get(path);
  heads.delete(path);
  if (head) disposeModel(head);
  useDocs.getState().drop(path);
}

/** Re-reads a file that changed on disk, but never over unsaved edits. */
export async function refreshDocument(path: string) {
  const doc = docs.get(path);
  if (!doc || doc.model.getAlternativeVersionId() !== doc.savedVersion) return;
  try {
    const content = await readFile(doc.root, path, doc.encoding);
    if (content.kind !== "text") return;
    const same = content.text.replace(/\r\n/g, "\n") === doc.model.getValue().replace(/\r\n/g, "\n");
    // Edits made while the read was in flight win.
    if (!same && doc.model.getAlternativeVersionId() === doc.savedVersion) apply(doc.root, path, content);
  } catch {
    /* the file may be mid-save or gone; keep what is on screen */
  }
}

export async function saveDocument(path: string): Promise<boolean> {
  const doc = docs.get(path);
  if (!doc) return false;
  if (doc.lossy) {
    toast.error(`${basename(path)} has bytes that are not valid ${doc.encoding}. Reopen it with another encoding first.`);
    return false;
  }
  const version = doc.model.getAlternativeVersionId();
  try {
    await writeFile(doc.root, path, doc.model.getValue(), doc.encoding, doc.bom);
    doc.savedVersion = version;
    syncDirty(path);
    void refreshGit(doc.root);
    return true;
  } catch (e) {
    toast.error(`Could not save ${basename(path)}: ${errorMessage(e)}`);
    return false;
  }
}

/**
 * The `HEAD` version of `path` as a model for the diff view's left side.
 * `null` when the file has no `HEAD` version.
 */
export async function loadHead(root: string, path: string, languageFrom?: Model): Promise<Model | null> {
  const encoding = docs.get(path)?.encoding;
  let content: FileContent | null;
  try {
    content = await readHeadFile(root, path, encoding);
  } catch (e) {
    toast.error(`Could not read the committed version: ${errorMessage(e)}`);
    content = null;
  }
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
