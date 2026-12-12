import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WebglAddon } from "@xterm/addon-webgl";

const { logs } = vi.hoisted(() => ({ logs: [] as string[] }));

vi.mock("@/shared/api/invoke", async (orig) => ({
  ...(await orig<typeof import("@/shared/api/invoke")>()),
  call: (command: string, args: { message?: string }) => {
    if (command === "log_write") logs.push(args.message ?? "");
    return Promise.resolve();
  },
}));

import { mountTerminal, type TerminalEntry } from "@/entities/session/lib/terminals";

function terminal() {
  const term = { open: vi.fn(), loadAddon: vi.fn() };
  return { entry: { term, fit: {}, host: null } as unknown as TerminalEntry, term };
}

/** A stand-in for the WebGL renderer, which needs a GPU. */
function renderer() {
  const gl = { onContextLoss: vi.fn(), dispose: vi.fn() };
  return { gl, make: () => gl as unknown as WebglAddon };
}

beforeEach(() => {
  logs.length = 0;
});

describe("mountTerminal", () => {
  it("opens the terminal in its host and draws it with WebGL", () => {
    const { entry, term } = terminal();
    const { gl, make } = renderer();
    const host = {} as HTMLElement;
    mountTerminal(entry, host, make);
    expect(term.open).toHaveBeenCalledWith(host);
    expect(entry.host).toBe(host);
    expect(term.loadAddon).toHaveBeenCalledWith(gl);
  });

  it("goes back to the DOM renderer when the WebGL context is lost", () => {
    const { gl, make } = renderer();
    mountTerminal(terminal().entry, {} as HTMLElement, make);
    expect(gl.dispose).not.toHaveBeenCalled();
    const lost = gl.onContextLoss.mock.calls[0][0] as () => void;
    lost();
    expect(gl.dispose).toHaveBeenCalledTimes(1);
  });

  it("still opens the terminal, and logs it, where WebGL is not available", () => {
    const { entry, term } = terminal();
    mountTerminal(entry, {} as HTMLElement, () => {
      throw new Error("no webgl2");
    });
    expect(term.open).toHaveBeenCalled();
    expect(entry.host).not.toBeNull();
    expect(term.loadAddon).not.toHaveBeenCalled();
    expect(logs.some((l) => l.includes("WebGL is not available") && l.includes("no webgl2"))).toBe(true);
  });

  it("still opens the terminal when loading the renderer fails", () => {
    const { entry, term } = terminal();
    term.loadAddon.mockImplementation(() => {
      throw new Error("shader failed");
    });
    mountTerminal(entry, {} as HTMLElement, renderer().make);
    expect(entry.host).not.toBeNull();
    expect(logs.some((l) => l.includes("shader failed"))).toBe(true);
  });
});
