import { memo, useMemo, useRef, useState } from "react";
import { clockTime, cn, markdownPreview, useNow } from "@/shared/lib";
import { AGENT_TICK_MS, anyRunning, shownState } from "../model/agent-state";
import { AutoHeight, CopyButton } from "@/shared/ui";
import { chatKey, useChats, useTranscript } from "../model/store";
import type { ChatEntry, ChatRef, Provider } from "../model/types";
import { EntryDialog } from "./EntryDialog";
import { EntryMark, entryLabel } from "./EntryMark";

/** Entries shown at first, and added by each "Show earlier". */
const PAGE = 30;
/** Rows of the first reveal appear one after another, this far apart, up to a cap. */
const STAGGER_MS = 32;
const STAGGER_STEPS = 14;

const Row = memo(function Row({
  entry,
  provider,
  delay,
  onOpen,
  running,
}: {
  entry: ChatEntry;
  provider: Provider;
  /** The entry started a subagent that is still running. */
  running?: boolean;
  /** Milliseconds to wait before fading in. */
  delay: number;
  onOpen: () => void;
}) {
  const isAction = entry.kind === "tool" || entry.kind === "shell";
  const preview = useMemo(() => (isAction ? entry.text : markdownPreview(entry.text)), [entry.text, isAction]);
  const time = entry.kind === "user" ? clockTime(entry.at) : "";

  return (
    <li
      className="group/row relative animate-in duration-[380ms] fill-mode-both fade-in-0 slide-in-from-left-1 motion-reduce:animate-none"
      style={delay ? { animationDelay: `${delay}ms` } : undefined}
    >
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
          <span className="flex min-w-0 flex-1 items-baseline gap-1.5 font-mono text-[0.6875rem] leading-[17px]">
            {entry.kind === "tool" && <span className="shrink-0 text-dim">{entry.tool}</span>}
            {running && (
              <span
                title="Agent still running"
                className="size-[7px] shrink-0 animate-spin self-center rounded-full border border-repo/25 border-t-repo border-r-repo motion-reduce:animate-none"
              />
            )}
            {entry.kind === "shell" && <span className="shrink-0 text-modified">$</span>}
            <span className={cn("min-w-0 truncate", entry.kind === "shell" ? "text-foreground" : "text-muted-foreground")}>
              {preview}
            </span>
          </span>
        ) : (
          <span
            className={cn(
              "line-clamp-2 min-w-0 flex-1 text-[0.75rem] leading-[17px] break-words",
              entry.kind === "user" ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {preview}
          </span>
        )}
        {time && <span className="shrink-0 pt-px text-[0.65625rem] leading-4 text-dim tabular-nums">{time}</span>}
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
 * in full. Renders nothing when the conversation cannot be read. With `agent`,
 * shows the chat of that subagent of `chat` instead.
 */
export function ChatTimeline({ chat, agent }: { chat: ChatRef; agent?: string }) {
  const state = useTranscript(chat, agent);
  // Tool calls that started a subagent still at work get a spinner, by the same
  // rule as the agent list: one silent for long (or cut off by a crash) stops
  // spinning. The list is kept fresh by the session row; a history chat has none.
  const agents = useChats((s) => s.agents[chatKey(chat)]);
  const now = useNow(AGENT_TICK_MS, anyRunning(agents));
  const running = useMemo(
    () =>
      new Set((agents ?? []).filter((a) => a.toolUseId && shownState(a, now) === "busy").map((a) => a.toolUseId)),
    [agents, now],
  );
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<number | null>(null);
  // Ids of the rows in the first reveal, in order; they fade in one by one.
  // Rows that come later (new messages, "Show earlier") fade in at once.
  const firstReveal = useRef<Map<string, number> | null>(null);

  if (state?.status === "hidden") return null;

  let body;
  if (!state || state.status === "loading") {
    body = <TimelineSkeleton />;
  } else if (!state.entries.length) {
    body = <p className="py-1.5 pl-[30px] text-[0.71875rem] text-dim">No messages yet</p>;
  } else {
    const { entries, title } = state;
    // Entries before `start` are behind "Show earlier".
    const start = Math.max(0, entries.length - shown);
    const visible = entries.slice(start);
    firstReveal.current ??= new Map(visible.map((e, i) => [e.id, Math.min(i, STAGGER_STEPS) * STAGGER_MS]));
    body = (
      <div className="pt-0.5 pb-1.5">
        {start > 0 && (
          <button
            type="button"
            onClick={() => setShown((n) => n + PAGE)}
            className="mb-0.5 ml-[18px] rounded-md px-3 py-1 text-[0.71875rem] text-dim outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            Show {Math.min(PAGE, start)} earlier of {start}
          </button>
        )}
        <ol className="ml-[18px] border-l border-border">
          {visible.map((entry, i) => (
            <Row
              key={entry.id || start + i}
              entry={entry}
              provider={chat.provider}
              delay={firstReveal.current?.get(entry.id) ?? 0}
              running={!!entry.toolUseId && running.has(entry.toolUseId)}
              onOpen={() => setOpen(start + i)}
            />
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

  // The height follows the content, so the skeleton turning into the list,
  // or a new message arriving, moves smoothly instead of jumping.
  return <AutoHeight>{body}</AutoHeight>;
}

/** Widths of the placeholder lines, as a share of the row. */
const SKELETON = [78, 94, 52, 86];

/** Placeholder rows on the rail while the transcript loads. */
function TimelineSkeleton() {
  return (
    <div role="status" aria-label="Loading chat" className="pt-0.5 pb-1.5">
      <ol className="ml-[18px] border-l border-border">
        {SKELETON.map((width, i) => (
          <li key={i} className="relative py-[9px] pr-2 pl-3">
            <span
              className="absolute top-[11px] -left-[4px] size-[7px] animate-pulse rounded-full bg-accent ring-[3px] ring-panel"
              style={{ animationDelay: `${i * 120}ms` }}
            />
            <span
              className="block h-[9px] animate-pulse rounded-full bg-accent"
              style={{ width: `${width}%`, animationDelay: `${i * 120}ms` }}
            />
          </li>
        ))}
      </ol>
    </div>
  );
}
