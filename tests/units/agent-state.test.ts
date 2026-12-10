import { describe, expect, it } from "vitest";
import { QUIET_AFTER_MS, anyRunning, shownState } from "@/entities/chat/model/agent-state";

describe("shownState", () => {
  const at = 1_000_000_000;

  it("shows a running agent busy until it has been silent for the quiet time", () => {
    const agent = { state: "running" as const, updatedAt: at };
    expect(shownState(agent, at)).toBe("busy");
    expect(shownState(agent, at + QUIET_AFTER_MS)).toBe("busy");
    // Time alone turns it quiet: a long silent command, or a crash that left it marked running.
    expect(shownState(agent, at + QUIET_AFTER_MS + 1)).toBe("quiet");
  });

  it("shows a finished agent done however long ago it wrote", () => {
    expect(shownState({ state: "done", updatedAt: at }, at + 10 * QUIET_AFTER_MS)).toBe("done");
  });
});

describe("anyRunning", () => {
  it("is true only while an agent is still marked running", () => {
    expect(anyRunning(undefined)).toBe(false);
    const base = { id: "a", agentType: "x", description: "d", depth: 1, updatedAt: 0 };
    expect(anyRunning([{ ...base, state: "done" }])).toBe(false);
    expect(anyRunning([{ ...base, state: "done" }, { ...base, id: "b", state: "running" }])).toBe(true);
  });
});
