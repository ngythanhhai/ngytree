import { useMemo, useState } from "react";
import { ChevronRightIcon, PlusIcon, XIcon } from "lucide-react";
import { AgentList, BackgroundList, ChatTimeline, useChatHidden, useChats } from "@/entities/chat";
import { closeSession, NewSessionMenu, sessionName, useSessions, type Session } from "@/entities/session";
import type { Repo } from "@/entities/repo";
import { cn } from "@/shared/lib";
import { Collapse, ErrorBoundary } from "@/shared/ui";

function Dot({ session }: { session: Session }) {
  if (session.status === "exited") {
    return <span className="size-2 shrink-0 rounded-full border border-dim" title="Exited" />;
  }
  return (
    <span
      className={cn(
        "size-2 shrink-0 rounded-full",
        session.unread ? "bg-primary shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_25%,transparent)]" : "bg-repo",
      )}
      title={session.unread ? "New output" : "Running"}
    />
  );
}

/** A session row. When Claude Code runs in it, a chevron opens its chat as a timeline below. */
function SessionRow({
  session: s,
  active,
  expanded,
  onToggle,
  onSelect,
}: {
  session: Session;
  active: boolean;
  expanded: boolean;
  /** Opens or closes the chat; flips it when `open` is not given. */
  onToggle: (open?: boolean) => void;
  onSelect: () => void;
}) {
  const chat = useChats((st) => st.links[s.id]);
  const hidden = useChatHidden(chat);
  const hasChat = !!chat && !hidden && s.status === "running";
  // Clicking the row selects the session and opens its chat. Clicking the
  // selected row with its chat open closes the chat again.
  const activate = () => {
    onSelect();
    if (hasChat) onToggle(!(active && expanded));
  };

  return (
    <li>
      <div
        role="button"
        tabIndex={0}
        onClick={activate}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            activate();
          }
        }}
        className={cn(
          "group flex h-8 items-center gap-2 rounded-md px-2 text-[0.78125rem] outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
          active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
        )}
      >
        <Dot session={s} />
        <span className="min-w-0 flex-1 truncate">{sessionName(s)}</span>
        {s.status === "exited" && <span className="text-[0.6875rem] text-dim">{s.exitCode ? `exit ${s.exitCode}` : "exited"}</span>}
        {hasChat && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={expanded ? "Hide Claude Code chat" : "Show Claude Code chat"}
            title={expanded ? "Hide chat" : "Show chat"}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            className="grid size-5 shrink-0 place-items-center rounded text-dim outline-none hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <ChevronRightIcon className={cn("size-3.5 transition-transform duration-200", expanded && "rotate-90")} />
          </button>
        )}
        <button
          type="button"
          aria-label={`Close ${sessionName(s)}`}
          title="Close session"
          onClick={(e) => {
            e.stopPropagation();
            closeSession(s.id);
          }}
          className="grid size-5 shrink-0 place-items-center rounded text-dim opacity-0 hover:bg-background hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
        >
          <XIcon className="size-3.5" />
        </button>
      </div>
      {hasChat && (
        <ErrorBoundary key={`agents:${chat.id}`} area="Session agents">
          <AgentList chat={chat} />
        </ErrorBoundary>
      )}
      {hasChat && (
        <ErrorBoundary key={`tasks:${chat.id}`} area="Session running commands">
          <BackgroundList session={s.id} />
        </ErrorBoundary>
      )}
      {hasChat && (
        <Collapse open={expanded}>
          <ErrorBoundary key={chat.id} area="Session chat timeline">
            <ChatTimeline chat={chat} />
          </ErrorBoundary>
        </Collapse>
      )}
    </li>
  );
}

export function SessionList({ repo, onSelect }: { repo: Repo; onSelect: () => void }) {
  const all = useSessions((s) => s.sessions);
  const activeId = useSessions((s) => s.activeByRepo[repo.id]);
  const setActive = useSessions((s) => s.setActive);
  const sessions = useMemo(() => all.filter((s) => s.repoId === repo.id), [all, repo.id]);
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between border-b px-3">
        <span className="font-medium">Sessions</span>
        <NewSessionMenu
          repo={repo}
          align="end"
          onStarted={onSelect}
          trigger={
            <button
              type="button"
              title="New terminal or agent"
              aria-label="New terminal or agent"
              className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground data-popup-open:bg-accent data-popup-open:text-foreground"
            >
              <PlusIcon className="size-4" />
            </button>
          }
        />
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {sessions.map((s) => (
          <SessionRow
            key={s.id}
            session={s}
            active={s.id === activeId}
            expanded={!!expanded[s.id]}
            onToggle={(open) => setExpanded((e) => ({ ...e, [s.id]: open ?? !e[s.id] }))}
            onSelect={() => {
              setActive(repo.id, s.id);
              onSelect();
            }}
          />
        ))}
        {sessions.length === 0 && (
          <li className="px-2 py-6 text-center text-[0.78125rem] text-dim">No sessions in {repo.name}</li>
        )}
      </ul>
    </div>
  );
}
