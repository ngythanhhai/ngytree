import type { ShortcutAction } from "./shortcut-keys";

export interface ShortcutHint {
  action: ShortcutAction;
  /** The key on the keyboard, without modifiers. */
  key: string;
  /** Needs Shift on top of the plain combo on macOS. */
  shift?: boolean;
  label: string;
}

/** The shortcuts the Get Started screen teaches; `matchShortcut` has the full set. */
export const HINTS: ShortcutHint[] = [
  { action: "newSession", key: "T", label: "New terminal" },
  { action: "quickOpen", key: "P", label: "Go to file" },
  { action: "searchFiles", key: "F", shift: true, label: "Search in files" },
  { action: "toggleSplit", key: "\\", label: "Split the terminal" },
  { action: "toggleLeft", key: "B", label: "Show or hide files" },
  { action: "openSettings", key: ",", label: "Settings" },
];

/** How a shortcut is written on this system: `⌘P` on macOS, `Ctrl+Shift+P` elsewhere (see `matchShortcut`). */
export function keysFor(hint: Pick<ShortcutHint, "key" | "shift">, isMac: boolean): string {
  if (!isMac) return `Ctrl+Shift+${hint.key}`;
  return `${hint.shift ? "⇧" : ""}⌘${hint.key}`;
}

/** The ⌘O hint for opening a folder, shown beside the button. */
export const OPEN_FOLDER_HINT: Pick<ShortcutHint, "key"> = { key: "O" };
