import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/entities/session/api/pty", () => ({ sessionWrite: vi.fn(), sessionResize: vi.fn() }));
vi.mock("@/shared/config", () => ({
  codeFontOptions: () => ({ fontFamily: "mono", fontSize: 12, lineHeight: 18 }),
  paletteById: () => ({ background: "#000" }),
  useAppearance: { getState: () => ({ palette: "x" }), subscribe: () => () => {} },
}));

import { createTerminal, disposeTerminal, forgetEnded, writeOutput } from "@/entities/session/lib/terminals";

const b64 = (text: string) => btoa(text);
let written = "";

beforeAll(() => {
  // The real xterm runs here without a DOM; record what reaches `write` instead of rendering it.
  const proto = Object.getPrototypeOf(createTerminal(999).term) as { write: (data: Uint8Array) => void };
  vi.spyOn(proto, "write").mockImplementation((data: Uint8Array) => {
    written += new TextDecoder().decode(data);
  });
});
beforeEach(() => {
  written = "";
});

describe("terminal output before the terminal exists", () => {
  it("keeps what a shell printed before dying at once, so its terminal shows why", () => {
    writeOutput(7, b64("zsh: bad rc file\n"));
    // The exit arrives before the session was added: not a closed session.
    expect(forgetEnded(7)).toBe(false);
    createTerminal(7);
    expect(written).toContain("zsh: bad rc file");
  });

  it("drops the output and the exit of a session the UI already closed", () => {
    disposeTerminal(8);
    writeOutput(8, b64("late output"));
    expect(forgetEnded(8)).toBe(true);
    // Its closed mark is gone once the exit came in.
    expect(forgetEnded(8)).toBe(false);
  });

  it("caps the output waiting for a terminal, keeping the newest", () => {
    const chunk = "x".repeat(300 * 1024);
    for (let i = 0; i < 5; i++) writeOutput(9, b64(chunk));
    writeOutput(9, b64("END"));
    createTerminal(9);
    expect(written.endsWith("END")).toBe(true);
    expect(written.length).toBeLessThanOrEqual(1024 * 1024 + 3);
  });
});
