import { describe, expect, it } from "vitest";
import { matchShortcut } from "@/pages/workspace/model/shortcut-keys";

const key = (code: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "shiftKey" | "altKey", boolean>> = {}) => ({
  code,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe("matchShortcut on macOS", () => {
  it("uses plain Cmd combos", () => {
    expect(matchShortcut(key("KeyT", { metaKey: true }), true)).toBe("newSession");
    expect(matchShortcut(key("KeyO", { metaKey: true }), true)).toBe("openFolder");
    expect(matchShortcut(key("Digit1", { metaKey: true }), true)).toBe("showTerminal");
    expect(matchShortcut(key("Digit2", { metaKey: true }), true)).toBe("showFile");
    expect(matchShortcut(key("KeyW", { metaKey: true }), true)).toBe("closeTab");
  });

  it("toggles the sidebars and opens settings", () => {
    expect(matchShortcut(key("KeyB", { metaKey: true }), true)).toBe("toggleLeft");
    expect(matchShortcut(key("KeyB", { metaKey: true, shiftKey: true }), true)).toBe("toggleRight");
    expect(matchShortcut(key("Comma", { metaKey: true }), true)).toBe("openSettings");
    expect(matchShortcut(key("KeyB", { ctrlKey: true }), false)).toBeNull();
    expect(matchShortcut(key("KeyB", { ctrlKey: true, shiftKey: true }), false)).toBe("toggleLeft");
  });

  it("splits the terminal view with Cmd+Backslash, Ctrl+Shift+Backslash elsewhere", () => {
    expect(matchShortcut(key("Backslash", { metaKey: true }), true)).toBe("toggleSplit");
    expect(matchShortcut(key("Backslash", { metaKey: true, shiftKey: true }), true)).toBeNull();
    expect(matchShortcut(key("Backslash", { ctrlKey: true, shiftKey: true }), false)).toBe("toggleSplit");
    // A bare Ctrl+\ is the shell's (SIGQUIT).
    expect(matchShortcut(key("Backslash", { ctrlKey: true }), false)).toBeNull();
  });

  it("opens Go to file with Cmd+P and Search in files with Cmd+Shift+F", () => {
    expect(matchShortcut(key("KeyP", { metaKey: true }), true)).toBe("quickOpen");
    expect(matchShortcut(key("KeyP", { metaKey: true, shiftKey: true }), true)).toBeNull();
    expect(matchShortcut(key("KeyF", { metaKey: true, shiftKey: true }), true)).toBe("searchFiles");
    // Plain Cmd+F is the editor's find.
    expect(matchShortcut(key("KeyF", { metaKey: true }), true)).toBeNull();
    // Elsewhere both take Ctrl+Shift, so a bare Ctrl+P / Ctrl+F still reaches the shell and the editor.
    expect(matchShortcut(key("KeyP", { ctrlKey: true, shiftKey: true }), false)).toBe("quickOpen");
    expect(matchShortcut(key("KeyF", { ctrlKey: true, shiftKey: true }), false)).toBe("searchFiles");
    expect(matchShortcut(key("KeyP", { ctrlKey: true }), false)).toBeNull();
    expect(matchShortcut(key("KeyF", { ctrlKey: true }), false)).toBeNull();
  });

  it("leaves Ctrl keys to the shell", () => {
    expect(matchShortcut(key("KeyT", { ctrlKey: true }), true)).toBeNull();
    expect(matchShortcut(key("KeyO", { ctrlKey: true }), true)).toBeNull();
  });

  it("leaves Cmd+Shift+O and Cmd+Shift+T to the editor", () => {
    expect(matchShortcut(key("KeyO", { metaKey: true, shiftKey: true }), true)).toBeNull();
    expect(matchShortcut(key("KeyT", { metaKey: true, shiftKey: true }), true)).toBeNull();
  });

  it("switches repos with Cmd+Shift+brackets", () => {
    expect(matchShortcut(key("BracketLeft", { metaKey: true, shiftKey: true }), true)).toBe("previousRepo");
    expect(matchShortcut(key("BracketRight", { metaKey: true, shiftKey: true }), true)).toBe("nextRepo");
    expect(matchShortcut(key("BracketRight", { metaKey: true }), true)).toBeNull();
  });

  it("ignores combos with Option", () => {
    expect(matchShortcut(key("KeyT", { metaKey: true, altKey: true }), true)).toBeNull();
  });
});

describe("matchShortcut elsewhere", () => {
  it("needs Ctrl+Shift, so a bare Ctrl+T still reaches the shell", () => {
    expect(matchShortcut(key("KeyT", { ctrlKey: true }), false)).toBeNull();
    expect(matchShortcut(key("KeyT", { ctrlKey: true, shiftKey: true }), false)).toBe("newSession");
  });

  it("switches repos with Ctrl+Shift+brackets", () => {
    expect(matchShortcut(key("BracketLeft", { ctrlKey: true, shiftKey: true }), false)).toBe("previousRepo");
    expect(matchShortcut(key("BracketRight", { ctrlKey: true, shiftKey: true }), false)).toBe("nextRepo");
  });
});
