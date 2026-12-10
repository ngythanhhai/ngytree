import { useMemo, useState } from "react";
import { ChevronRightIcon, GitBranchIcon } from "lucide-react";
import { ChatTimeline, chatKey, useChatHidden, useChats, type ChatSummary } from "@/entities/chat";
import { cn, relativeTime } from "@/shared/lib";
import { Collapse, ErrorBoundary } from "@/shared/ui";
import { useChatHistory } from "../model/useChatHistory";

function HistoryRow({ chat, expanded, onToggle }: { chat: ChatSummary; expanded: boolean; onToggle: () => void }) {
  // A conversation that fails to load is dropped from the list, not shown broken.
  if (useChatHidden(chat)) return null;
  return (
    <li>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        title={chat.title}
        // Same shape as a session row, so both timelines line up on one rail.
        className={cn(
          "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[0.78125rem] outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
          expanded ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
        )}
      >
        <span aria-hidden className="size-2 shrink-0 rounded-full border border-dim" />
        <span className="min-w-0 flex-1 truncate">{chat.title}</span>
        {chat.place && (
          <span
            title={chat.worktree ? `Worktree ${chat.place}` : `In ${chat.place}`}
            className="flex max-w-[40%] min-w-0 shrink items-center gap-1 font-mono text-[0.65625rem] text-dim"
          >
            {chat.worktree && <GitBranchIcon className="size-3 shrink-0" />}
            <span className="truncate">{chat.place}</span>
          </span>
        )}
        <span className="shrink-0 text-[0.6875rem] text-dim tabular-nums">{relativeTime(chat.updatedAt)}</span>
        <ChevronRightIcon className={cn("size-3.5 shrink-0 text-dim transition-transform duration-200", expanded && "rotate-90")} />
      </button>
      <Collapse open={expanded}>
        <ErrorBoundary area="History timeline">
          <ChatTimeline chat={chat} />
        </ErrorBoundary>
      </Collapse>
    </li>
  );
}

/**
 * Past Claude Code conversations of the repo, under the sessions. Collapsed by
 * default; conversations running in a session are listed there instead.
 */
export function ChatHistory({ cwd }: { cwd: string }) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const items = useChatHistory(cwd, open);
  const links = useChats((s) => s.links);
  const past = useMemo(() => {
    const live = new Set(Object.values(links).flatMap((c) => (c ? [chatKey(c)] : [])));
    return (items ?? []).filter((c) => !live.has(chatKey(c)));
  }, [items, links]);

  return (
    <section className="flex max-h-[55%] min-h-0 shrink-0 flex-col border-t">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-9 shrink-0 items-center gap-1.5 px-3 text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset",
          open && "border-b",
        )}
      >
        <ChevronRightIcon className={cn("size-3.5 text-dim transition-transform duration-200", open && "rotate-90")} />
        <span className="font-medium">History</span>
        {open && items && <span className="ml-auto text-[0.6875rem] text-dim tabular-nums">{past.length}</span>}
      </button>
      <Collapse open={open} className="min-h-0" innerClassName="flex flex-col">
        <ul className="min-h-0 flex-1 overflow-y-auto p-1.5 in-data-animating:overflow-hidden">
          {items === null ? (
            <li className="px-2 py-1 text-[0.71875rem] text-dim">Loading…</li>
          ) : past.length === 0 ? (
            <li className="px-2 py-1 text-[0.71875rem] text-dim">No earlier Claude Code chats in this repo</li>
          ) : (
            past.map((c) => {
              const key = chatKey(c);
              return (
                <HistoryRow
                  key={key}
                  chat={c}
                  expanded={!!expanded[key]}
                  onToggle={() => setExpanded((e) => ({ ...e, [key]: !e[key] }))}
                />
              );
            })
          )}
        </ul>
      </Collapse>
    </section>
  );
}
