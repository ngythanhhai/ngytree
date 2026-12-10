import { useEffect, useMemo, useRef, useState } from "react";
import { FileTypeIcon, listFiles, openFilesOf, useSelection } from "@/entities/file";
import type { Repo } from "@/entities/repo";
import { errorMessage } from "@/shared/api";
import { basename, cn, dirname, joinPath, relativeTo } from "@/shared/lib";
import { Dialog, DialogContent, DialogTitle } from "@/shared/ui/dialog";
import { filterFiles } from "../lib/fuzzy";

/** Rows the list shows at most. */
const SHOWN = 50;

/**
 * "Go to file": type part of a name (or letters of its path in order) and open the best match.
 * The file list is read each time the box opens, so it is never stale.
 */
export function QuickOpen({ repo, open, onOpenChange }: { repo: Repo | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [files, setFiles] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const root = repo?.path;

  useEffect(() => {
    if (!open || !root) return;
    let live = true;
    setQuery("");
    setIndex(0);
    setFiles(null);
    setError(null);
    listFiles(root).then(
      (f) => live && setFiles(f),
      (e) => live && setError(errorMessage(e)),
    );
    return () => {
      live = false;
    };
  }, [open, root]);

  const shown = useMemo(() => {
    if (!files || !root) return [];
    const recent = [...openFilesOf(root)].reverse().map((p) => relativeTo(root, p));
    return filterFiles(files, query, SHOWN, recent);
  }, [files, query, root, open]);

  // Keep the picked row in view as the arrow keys move it.
  useEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index, shown]);

  const pick = (rel: string | undefined) => {
    if (!rel || !root) return;
    onOpenChange(false);
    useSelection.getState().open(root, joinPath(root, rel));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (shown.length === 0) return;
      setIndex((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length);
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      pick(shown[index]);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[18%] w-[min(560px,calc(100vw-48px))] -translate-y-0">
        <DialogTitle className="sr-only">Go to file</DialogTitle>
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={repo ? `Go to file in ${repo.name}` : "Open a folder first"}
          aria-label="Go to file"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          className="h-11 shrink-0 border-b bg-transparent px-4 text-[0.875rem] outline-none placeholder:text-dim"
        />
        <ul ref={list} role="listbox" aria-label="Files" className="max-h-[50vh] min-h-0 overflow-y-auto py-1">
          {shown.map((rel, i) => (
            <li
              key={rel}
              role="option"
              aria-selected={i === index}
              onMouseMove={() => i !== index && setIndex(i)}
              onClick={() => pick(rel)}
              className={cn(
                "flex cursor-default items-center gap-2 px-4 py-1.5 text-[0.8125rem]",
                i === index ? "bg-accent text-foreground" : "text-foreground/90",
              )}
            >
              <FileTypeIcon name={basename(rel)} className="size-3.5 shrink-0 text-dim" />
              <span className="shrink-0">{basename(rel)}</span>
              {rel.includes("/") && <span className="min-w-0 truncate text-[0.75rem] text-dim">{dirname(rel)}</span>}
            </li>
          ))}
        </ul>
        {error && <p className="px-4 py-3 text-[0.78125rem] text-destructive select-text">{error}</p>}
        {!error && files === null && open && <p className="px-4 py-3 text-[0.78125rem] text-dim">Reading files…</p>}
        {files !== null && shown.length === 0 && <p className="px-4 py-3 text-[0.78125rem] text-dim">No files match.</p>}
      </DialogContent>
    </Dialog>
  );
}
