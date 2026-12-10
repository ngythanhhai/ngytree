import { useState } from "react";
import { cn, duration, useNow } from "@/shared/lib";
import { Collapse, ErrorBoundary } from "@/shared/ui";
import { AGENT_TICK_MS, anyRunning, shownState, type AgentShown as Shown } from "../model/agent-state";
import { useAgents } from "../model/store";
import type { AgentSummary, ChatRef } from "../model/types";
import { ChatTimeline } from "./ChatTimeline";

/** Busy: a half ring that turns, like the agent's own title. Quiet: a dashed ring. Done: a hollow dot. */
function AgentMark({ state }: { state: Shown }) {
  return (
    <span
      aria-hidden
      className={cn(
        "block size-[9px] shrink-0 rounded-full",
        state === "busy" && "animate-spin border-[1.5px] border-repo/25 border-t-repo border-r-repo [animation-duration:1.1s] motion-reduce:animate-none",
        state === "quiet" && "border border-dashed border-muted-foreground",
        state === "done" && "border border-dim",
      )}
    />
  );
}

const LABEL: Record<Shown, string> = {
  busy: "Running",
  quiet: "Running, no activity for a while",
  done: "Finished",
};

function AgentRow({ chat, agent, now }: { chat: ChatRef; agent: AgentSummary; now: number }) {
  const [open, setOpen] = useState(false);
  const state = shownState(agent, now);
  const started = agent.startedAt ? Date.parse(agent.startedAt) : NaN;
  // Finished agents show how long they ran; running ones how long they have been at it.
  const took = Number.isNaN(started) ? "" : duration((state === "done" ? agent.updatedAt : now) - started);

  return (
    <li>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        title={`${LABEL[state]}: ${agent.description} (${agent.agentType}). ${open ? "Hide" : "Show"} its chat`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
        style={{ paddingLeft: `${12 + (agent.depth - 1) * 12}px` }}
        className="relative flex h-7 cursor-default items-center gap-2 rounded-md pr-2 text-[0.75rem] outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        <AgentMark state={state} />
        <span className={cn("min-w-0 flex-1 truncate", state === "done" ? "text-muted-foreground" : "text-foreground")}>
          {agent.description}
        </span>
        <span className="max-w-[40%] shrink-0 truncate text-[0.6875rem] text-dim">{agent.agentType}</span>
        {took && <span className="shrink-0 text-[0.6875rem] text-dim tabular-nums">{took}</span>}
      </div>
      <Collapse open={open}>
        <ErrorBoundary area="Agent chat timeline">
          <ChatTimeline chat={chat} agent={agent.id} />
        </ErrorBoundary>
      </Collapse>
    </li>
  );
}

/**
 * The subagents a chat started, under its session row. Running ones are always
 * listed; finished ones fold into one line until opened. Each opens its own
 * chat as a timeline. Renders nothing for a chat without agents.
 */
export function AgentList({ chat }: { chat: ChatRef }) {
  const agents = useAgents(chat);
  const [showDone, setShowDone] = useState(false);
  // A silent agent writes nothing, so nothing re-renders the list: tick, so its
  // duration grows and it turns quiet on time.
  const now = useNow(AGENT_TICK_MS, anyRunning(agents));
  if (!agents?.length) return null;

  const done = agents.filter((a) => a.state === "done");
  const shown = showDone ? agents : agents.filter((a) => a.state !== "done");

  return (
    <ul aria-label="Agents" className="ml-[13px] border-l border-border pl-0.5">
      {shown.map((a) => (
        <AgentRow key={a.id} chat={chat} agent={a} now={now} />
      ))}
      {done.length > 0 && (
        <li>
          <button
            type="button"
            aria-expanded={showDone}
            onClick={() => setShowDone((v) => !v)}
            className="flex h-6 items-center rounded-md px-3 text-[0.71875rem] text-dim outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            {showDone ? "Hide finished agents" : `${done.length} finished agent${done.length > 1 ? "s" : ""}`}
          </button>
        </li>
      )}
    </ul>
  );
}
