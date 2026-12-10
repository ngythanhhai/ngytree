import { memo, useMemo, useState } from "react";
import { clockTime, cn, markdownPreview } from "@/shared/lib";
import { CopyButton } from "@/shared/ui";
import { useTranscript } from "../model/store";
import type { ChatEntry, ChatRef, Provider } from "../model/types";
import { EntryDialog } from "./EntryDialog";
import { EntryMark, entryLabel } from "./EntryMark";

/** Entries shown at first, and added by each "Show earlier". */
const PAGE = 30;

const Row = memo(function Row({
  entry,
  provider,
  onOpen,
}: {
  entry: ChatEntry;
  provider: Provider;
  onOpen: () => void;
}) {
  const isAction = entry.kind === "tool" || entry.kind === "shell";
  const preview = useMemo(() => (isAction ? entry.text : markdownPreview(entry.text)), [entry.text, isAction]);
  const time = entry.kind === "user" ? clockTime(entry.at) : "";

  return (
    <li className="group/row relative">
      {/* Centred on the 1px rail, level with the first line of text. */}
      <EntryMark kind={entry.kind} className={cn("absolute", isAction ? "top-[11px] -left-[3px]" : "top-[10px] -left-[4px]")} />
      <div
        role="button"
        tabIndex={0}
        title={`${entryLabel(entry, provider)}: open in full`}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen();
          }
        }}
        className="flex min-h-7 cursor-default items-start gap-1.5 rounded-md py-[5px] pr-1 pl-3 outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        {isAction ? (
          <span className="flex min-w-0 flex-1 items-baseline gap-1.5 font-mono text-[11px] leading-[17px]">
            {entry.kind === "tool" && <span className="shrink-0 text-dim">{entry.tool}</span>}
            {entry.kind === "shell" && <span className="shrink-0 text-modified">$</span>}
            <span className={cn("min-w-0 truncate", entry.kind === "shell" ? "text-foreground" : "text-muted-foreground")}>
              {preview}
            </span>
          </span>
        ) : (
          <span
            className={cn(
              "line-clamp-2 min-w-0 flex-1 text-[12px] leading-[17px] break-words",
              entry.kind === "user" ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {preview}
          </span>
        )}
        {time && <span className="shrink-0 pt-px text-[10.5px] leading-4 text-dim tabular-nums">{time}</span>}
        {entry.command && (
          <CopyButton
            text={entry.command}
            label="Copy command"
            className="-my-0.5 size-5 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
          />
        )}
      </div>
    </li>
  );
});

/**
 * A conversation as a timeline under its session or history row: one short line
 * per prompt, reply and command, newest at the bottom. Clicking a line opens it
 * in full. Renders nothing when the conversation cannot be read.
 */
export function ChatTimeline({ chat }: { chat: ChatRef }) {
  const state = useTranscript(chat);
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<number | null>(null);

  if (!state || state.status === "hidden") return null;
  if (state.status === "loading") return <p className="py-1.5 pl-[30px] text-[11.5px] text-dim">Loading…</p>;
  const { entries, title } = state;
  if (!entries.length) return <p className="py-1.5 pl-[30px] text-[11.5px] text-dim">No messages yet</p>;

  // Entries before `start` are behind "Show earlier".
  const start = Math.max(0, entries.length - shown);

  return (
    <div className="pt-0.5 pb-1.5">
      {start > 0 && (
        <button
          type="button"
          onClick={() => setShown((n) => n + PAGE)}
          className="mb-0.5 ml-[18px] rounded-md px-3 py-1 text-[11.5px] text-dim outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          Show {Math.min(PAGE, start)} earlier of {start}
        </button>
      )}
      <ol className="ml-[18px] border-l border-border">
        {entries.slice(start).map((entry, i) => (
          <Row key={entry.id || start + i} entry={entry} provider={chat.provider} onOpen={() => setOpen(start + i)} />
        ))}
      </ol>
      <EntryDialog
        entries={entries}
        index={open}
        provider={chat.provider}
        title={title}
        onIndexChange={(i) => {
          setOpen(i);
          if (i < start) setShown(entries.length - i);
        }}
        onClose={() => setOpen(null)}
      />
    </div>
  );
}
