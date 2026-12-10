import { useEffect, useMemo, useRef } from "react";
import { CaseSensitiveIcon, RegexIcon, WholeWordIcon } from "lucide-react";
import { FileTypeIcon, useSelection, type SearchMatch, type SearchOptions } from "@/entities/file";
import type { Repo } from "@/entities/repo";
import { basename, cn, dirname, joinPath } from "@/shared/lib";
import { highlightParts } from "../lib/highlight";
import { emptySearch, isStale, useSearch } from "../model/search-store";

/** How long typing pauses before the search runs by itself. */
const TYPING_PAUSE_MS = 250;

function Toggle({ label, pressed, onClick, children }: { label: string; pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
        pressed ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Hit({ match, ran, onOpen }: { match: SearchMatch; ran: { query: string; options: SearchOptions } | null; onOpen: () => void }) {
  const parts = useMemo(() => (ran ? highlightParts(match.text.trimStart(), ran.query, ran.options) : [{ text: match.text, hit: false }]), [match.text, ran]);
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`Line ${match.line}`}
      className="flex w-full min-w-0 items-baseline gap-2 rounded-sm py-0.5 pr-2 pl-6 text-left text-[0.75rem] hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none"
    >
      <span className="w-8 shrink-0 text-right font-mono text-[0.6875rem] text-dim">{match.line}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-foreground/85">
        {parts.map((p, i) =>
          p.hit ? (
            <mark key={i} className="rounded-[2px] bg-modified/25 text-foreground">
              {p.text}
            </mark>
          ) : (
            <span key={i}>{p.text}</span>
          ),
        )}
      </span>
    </button>
  );
}

/** "Search in files" for one repo: a box with case, whole word and regex switches, and the hits grouped by file. */
export function SearchPanel({ repo, focusKey }: { repo: Repo; focusKey: number }) {
  const state = useSearch((s) => s.byRoot[repo.path]) ?? emptySearch;
  const { patch, run } = useSearch.getState();
  const openFile = useSelection((s) => s.open);
  const input = useRef<HTMLInputElement>(null);
  const { query, options } = state;

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusKey]);

  // Search by itself a moment after typing or flipping a switch stops, and when the panel
  // comes back with a query that was typed but never searched (the view was switched meanwhile).
  const stale = isStale(state);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!stale) return;
    timer.current = setTimeout(() => void run(repo.path), TYPING_PAUSE_MS);
    return () => clearTimeout(timer.current);
  }, [stale, query, options, repo.path, run]);

  const groups = useMemo(() => {
    const byPath = new Map<string, SearchMatch[]>();
    for (const m of state.result?.matches ?? []) {
      const list = byPath.get(m.path);
      if (list) list.push(m);
      else byPath.set(m.path, [m]);
    }
    return [...byPath];
  }, [state.result]);

  const toggle = (key: keyof SearchOptions) => patch(repo.path, { options: { ...options, [key]: !options[key] } });
  const count = state.result?.matches.length ?? 0;

  let summary: React.ReactNode = null;
  if (state.status === "searching") summary = "Searching…";
  else if (state.status === "error") summary = <span className="text-destructive select-text">{state.error}</span>;
  else if (state.status === "done") {
    summary =
      count === 0
        ? "No results"
        : `${state.result?.truncated ? "First " : ""}${count} result${count === 1 ? "" : "s"} in ${groups.length} file${groups.length === 1 ? "" : "s"}`;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-1.5 border-b px-2 py-2">
        <input
          ref={input}
          value={query}
          onChange={(e) => patch(repo.path, { query: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              // Now, not after the pause; the pause's own search would only repeat it.
              clearTimeout(timer.current);
              void run(repo.path);
            }
          }}
          placeholder="Search in files"
          aria-label="Search in files"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          className="h-7 w-full rounded-md border border-input bg-background px-2 text-[0.78125rem] outline-none placeholder:text-dim focus-visible:ring-2 focus-visible:ring-ring/60"
        />
        <div className="flex items-center gap-0.5">
          <Toggle label="Match case" pressed={options.case_sensitive} onClick={() => toggle("case_sensitive")}>
            <CaseSensitiveIcon className="size-4" />
          </Toggle>
          <Toggle label="Match whole word" pressed={options.whole_word} onClick={() => toggle("whole_word")}>
            <WholeWordIcon className="size-4" />
          </Toggle>
          <Toggle label="Use regular expression" pressed={options.regex} onClick={() => toggle("regex")}>
            <RegexIcon className="size-4" />
          </Toggle>
        </div>
        {summary && <p className="text-[0.71875rem] text-muted-foreground">{summary}</p>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {groups.map(([path, matches]) => (
          <div key={path} className="[content-visibility:auto] [contain-intrinsic-size:auto_48px]">
            <div className="flex items-center gap-1.5 px-2 py-1 text-[0.78125rem]" title={path}>
              <FileTypeIcon name={basename(path)} className="size-3.5 shrink-0 text-dim" />
              <span className="shrink-0 font-medium">{basename(path)}</span>
              {path.includes("/") && <span className="min-w-0 truncate text-[0.71875rem] text-dim">{dirname(path)}</span>}
              <span className="ml-auto shrink-0 rounded-full bg-muted px-1.5 font-mono text-[0.65625rem] text-muted-foreground">{matches.length}</span>
            </div>
            {matches.map((m) => (
              <Hit
                key={`${m.line}:${m.column}`}
                match={m}
                ran={state.ran}
                onOpen={() => openFile(repo.path, joinPath(repo.path, path), { line: m.line, column: m.column })}
              />
            ))}
          </div>
        ))}
        {state.status === "idle" && !query && (
          <p className="px-3 py-6 text-center text-[0.78125rem] text-dim">Type to search the files of {repo.name}. Ignored and binary files are skipped.</p>
        )}
      </div>
    </div>
  );
}
