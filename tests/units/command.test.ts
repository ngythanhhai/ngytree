import { describe, expect, it } from "vitest";
import { commandPath, shortCommand } from "@/entities/chat/lib/command";

describe("shortCommand", () => {
  it("cuts every absolute path to its last part", () => {
    expect(shortCommand("/opt/homebrew/bin/python3 s.py --fast")).toBe("python3 s.py --fast");
    expect(shortCommand("/opt/homebrew/bin/python3 /private/tmp/claude-501/x/s.py")).toBe("python3 s.py");
    expect(shortCommand("/usr/bin/true")).toBe("true");
    expect(shortCommand("rsync /a/src/ /b/dst")).toBe("rsync src dst");
  });

  it("leaves what is not an absolute path alone, and collapses whitespace", () => {
    expect(shortCommand("python3   s.py")).toBe("python3 s.py");
    expect(shortCommand("./run.sh a/b --out=/x/y")).toBe("./run.sh a/b --out=/x/y");
    expect(shortCommand("  node  b.js  ")).toBe("node b.js");
  });

  it("does not break on an empty or odd line", () => {
    expect(shortCommand("")).toBe("");
    expect(shortCommand("/")).toBe("/");
    expect(shortCommand("/ x")).toBe("/ x");
    expect(shortCommand("//")).toBe("//");
  });
});

describe("commandPath", () => {
  it("finds the script an interpreter runs", () => {
    expect(commandPath("/opt/homebrew/Cellar/python@3.13/Python.app/Contents/MacOS/Python /private/tmp/x/s.py")).toBe("/private/tmp/x/s.py");
    expect(commandPath("node --inspect /w/app.js --port 1")).toBe("/w/app.js");
    expect(commandPath("python3 -u /w/s.py")).toBe("/w/s.py");
  });

  it("looks through env, and finds no script in inline code or a module", () => {
    expect(commandPath("/usr/bin/env python3 /w/s.py")).toBe("/w/s.py");
    expect(commandPath("env -i FOO=1 /w/run.sh")).toBe("/w/run.sh");
    expect(commandPath("env")).toBeUndefined();
    expect(commandPath("bash -c sleep 10 && rm /tmp/lock")).toBeUndefined();
    expect(commandPath("python3 -m http.server -d /tmp/site")).toBeUndefined();
    expect(commandPath("node -e console.log(1) /w/x")).toBeUndefined();
  });

  it("takes the first argument that is not a flag, and only if it is a path", () => {
    expect(commandPath("python3 -u -B /w/s.py /w/other")).toBe("/w/s.py");
    expect(commandPath("python3 -u s.py /w/other")).toBeUndefined();
  });

  it("is the program itself when that is a script, not an interpreter", () => {
    expect(commandPath("/w/run.sh --fast /data/x")).toBe("/w/run.sh");
  });

  it("is nothing when the command names no absolute path", () => {
    expect(commandPath("python3 s.py")).toBeUndefined();
    expect(commandPath("npm run dev")).toBeUndefined();
    expect(commandPath("./run.sh /w/x")).toBeUndefined();
    expect(commandPath("python3 -c print(1)")).toBeUndefined();
    expect(commandPath("")).toBeUndefined();
    expect(commandPath("/")).toBeUndefined();
  });
});
