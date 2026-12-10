import { lazy } from "react";
import { logWrite } from "@/shared/api";

/** Loading the editor longer than this is written to the app log. */
const SLOW_MS = 300;

let loading: Promise<typeof import("./ui/FileTab")> | null = null;

/** Loads Monaco and the File tab once; later calls share the same load. */
function load() {
  if (!loading) {
    const started = performance.now();
    loading = import("./ui/FileTab").then((mod) => {
      const ms = Math.round(performance.now() - started);
      if (ms > SLOW_MS) logWrite("info", `Loaded the editor in ${ms}ms`);
      return mod;
    });
    // A failed load must not stick: the next attempt tries again.
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

/** Monaco is large, so the editor loads on first use, or earlier through `preloadEditor`. */
export const FileTab = lazy(load);

/** Starts loading the editor in the background, so the first file opens without waiting for it. */
export function preloadEditor(): void {
  void load().catch(() => {});
}

/**
 * Forgets an open file's editor model, unsaved edits included. The module is
 * imported lazily: a static import would pull Monaco into the main bundle.
 */
export function closeDocument(path: string): void {
  void import("./model/documents").then((m) => m.closeDocument(path)).catch(() => {});
}

/**
 * Moves the open files at or under `from` to `to` after a rename on disk,
 * unsaved edits included. Resolves once they have moved.
 */
export async function renameDocuments(from: string, to: string): Promise<void> {
  const m = await import("./model/documents");
  m.renameDocuments(from, to);
}
