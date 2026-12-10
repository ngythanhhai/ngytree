import type { AgentSummary } from "./types";

/** A running agent whose transcript has not changed for this long is shown as quiet, not busy. */
export const QUIET_AFTER_MS = 15 * 60_000;
/** How often running agents' labels age (durations, busy to quiet). */
export const AGENT_TICK_MS = 30_000;

/**
 * Busy: at work. Quiet: still marked running but silent for a while, which is
 * also what an agent cut off by a crash looks like. Done: finished.
 */
export type AgentShown = "busy" | "quiet" | "done";

export function shownState(agent: Pick<AgentSummary, "state" | "updatedAt">, now: number): AgentShown {
  if (agent.state === "done") return "done";
  return now - agent.updatedAt > QUIET_AFTER_MS ? "quiet" : "busy";
}

export const anyRunning = (agents: readonly AgentSummary[] | undefined) => !!agents?.some((a) => a.state === "running");
