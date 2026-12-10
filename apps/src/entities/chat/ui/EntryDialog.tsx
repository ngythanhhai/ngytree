import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { dateTime } from "@/shared/lib";
import { CodeBlock, Dialog, DialogClose, DialogContent, DialogTitle, ErrorBoundary, Markdown } from "@/shared/ui";
import type { ChatEntry, Provider } from "../model/types";
import { EntryMark, entryLabel } from "./EntryMark";

function EntryBody({ entry }: { entry: ChatEntry }) {
  if (entry.kind === "user" || entry.kind === "assistant") return <Markdown source={entry.text} />;
  if (entry.kind === "shell") return <CodeBlock code={entry.command ?? entry.text} lang="sh" />;
  return (
    <div className="text-[0.8125rem] text-foreground/90">
      {entry.text && entry.text !== entry.command && <p className="mb-2">{entry.text}</p>}
      {entry.command && <CodeBlock code={entry.command} lang="sh" />}
      {entry.detail && <CodeBlock code={entry.detail} lang="json" />}
    </div>
  );
}

const navButton =
  "grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-30";

/** One timeline entry in full. Left and right arrows step through the conversation. */
export function EntryDialog({
  entries,
  index,
  provider,
  title,
  onIndexChange,
  onClose,
}: {
  entries: ChatEntry[];
  index: number | null;
  provider: Provider;
  title: string;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const entry = index === null ? undefined : entries[index];
  const at = entry ? dateTime(entry.at) : "";
  const step = (delta: number) => {
    if (index === null) return;
    const next = index + delta;
    if (next >= 0 && next < entries.length) onIndexChange(next);
  };

  return (
    <Dialog open={!!entry} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        onKeyDown={(e) => {
          if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
          if (e.key === "ArrowLeft") step(-1);
          else if (e.key === "ArrowRight") step(1);
        }}
      >
        {entry && index !== null && (
          <>
            <header className="flex h-12 shrink-0 items-center gap-2.5 border-b pr-2 pl-4">
              <EntryMark kind={entry.kind} className="ring-popover" />
              <DialogTitle className="min-w-0 truncate">
                {entryLabel(entry, provider)}
                <span className="ml-2 font-normal text-dim">{title}</span>
              </DialogTitle>
              <span className="ml-auto shrink-0 text-[0.71875rem] text-dim tabular-nums">
                {at && <span className="mr-3">{at}</span>}
                {index + 1} of {entries.length}
              </span>
              <div className="flex shrink-0 items-center">
                <button type="button" aria-label="Previous" title="Previous (←)" disabled={index === 0} onClick={() => step(-1)} className={navButton}>
                  <ChevronLeftIcon className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next"
                  title="Next (→)"
                  disabled={index === entries.length - 1}
                  onClick={() => step(1)}
                  className={navButton}
                >
                  <ChevronRightIcon className="size-4" />
                </button>
                <DialogClose />
              </div>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3 select-text">
              <ErrorBoundary
                key={entry.id}
                area="Chat entry"
                fallback={<p className="text-[0.8125rem] text-muted-foreground">This message could not be shown.</p>}
              >
                <EntryBody entry={entry} />
              </ErrorBoundary>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
