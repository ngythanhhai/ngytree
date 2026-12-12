import { describe, expect, it } from "vitest";
import { shortCommand } from "@/entities/chat/lib/command";

describe("shortCommand", () => {
  it("cuts the program's path to its name", () => {
    expect(shortCommand("/opt/homebrew/bin/python3 s.py --fast")).toBe("python3 s.py --fast");
    expect(shortCommand("/usr/bin/true")).toBe("true");
  });

  it("leaves a command that is not a path alone, and collapses whitespace", () => {
    expect(shortCommand("python3   s.py")).toBe("python3 s.py");
    expect(shortCommand("./run.sh /a/b")).toBe("./run.sh /a/b");
    expect(shortCommand("  node /a/b.js  ")).toBe("node /a/b.js");
  });

  it("does not break on an empty or odd line", () => {
    expect(shortCommand("")).toBe("");
    expect(shortCommand("/")).toBe("/");
    expect(shortCommand("/ x")).toBe("/ x");
  });
});
