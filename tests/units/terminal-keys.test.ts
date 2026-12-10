import { describe, expect, it, vi } from "vitest";

vi.mock("@/entities/session/api/pty", () => ({ sessionWrite: vi.fn(), sessionResize: vi.fn() }));
vi.mock("@/shared/api", () => ({ openUrl: vi.fn() }));

import { keySequence, NEWLINE_SEQUENCE } from "@/entities/session/lib/terminals";

const key = (over: Partial<KeyboardEvent>) => ({
  key: "Enter",
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ctrlKey: false,
  isComposing: false,
  ...over,
});

describe("keySequence", () => {
  it("turns Shift+Enter and Option+Enter into a new line", () => {
    expect(keySequence(key({ shiftKey: true }))).toBe(NEWLINE_SEQUENCE);
    expect(keySequence(key({ altKey: true }))).toBe(NEWLINE_SEQUENCE);
    expect(NEWLINE_SEQUENCE).toBe("\x1b\r");
  });

  it("leaves plain Enter, app shortcuts, IME input and other keys to xterm", () => {
    expect(keySequence(key({}))).toBeNull();
    expect(keySequence(key({ shiftKey: true, metaKey: true }))).toBeNull();
    expect(keySequence(key({ shiftKey: true, ctrlKey: true }))).toBeNull();
    expect(keySequence(key({ shiftKey: true, isComposing: true }))).toBeNull();
    expect(keySequence(key({ key: "a", shiftKey: true }))).toBeNull();
  });
});
