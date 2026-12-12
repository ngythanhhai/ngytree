import { describe, expect, it } from "vitest";
import { HINTS, keysFor } from "@/pages/workspace/model/shortcut-hints";
import { matchShortcut } from "@/pages/workspace/model/shortcut-keys";

describe("keysFor", () => {
  it("writes macOS shortcuts with symbols and others with Ctrl+Shift", () => {
    expect(keysFor({ key: "P" }, true)).toBe("⌘P");
    expect(keysFor({ key: "F", shift: true }, true)).toBe("⇧⌘F");
    expect(keysFor({ key: "P" }, false)).toBe("Ctrl+Shift+P");
    expect(keysFor({ key: "F", shift: true }, false)).toBe("Ctrl+Shift+F");
  });
});

describe("HINTS", () => {
  const codeFor = (key: string) => (key === "\\" ? "Backslash" : key === "," ? "Comma" : `Key${key}`);

  it("name keys that really trigger the action they teach", () => {
    for (const hint of HINTS) {
      const mac = { code: codeFor(hint.key), metaKey: true, ctrlKey: false, shiftKey: !!hint.shift, altKey: false };
      expect(matchShortcut(mac, true)).toBe(hint.action);
      const other = { code: codeFor(hint.key), metaKey: false, ctrlKey: true, shiftKey: true, altKey: false };
      expect(matchShortcut(other, false)).toBe(hint.action);
    }
  });
});
