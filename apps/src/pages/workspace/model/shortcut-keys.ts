export type ShortcutAction =
  | "newSession"
  | "openFolder"
  | "showTerminal"
  | "showFile"
  | "closeTab"
  | "previousRepo"
  | "nextRepo";

type KeyInfo = Pick<KeyboardEvent, "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

/**
 * Which app shortcut a key press is, if any.
 *
 * Plain shortcuts are Cmd+key on macOS, which a terminal never uses, and Ctrl+Shift+key
 * elsewhere, so a bare Ctrl+key still reaches the shell. Shifted Cmd combos on macOS
 * (Cmd+Shift+O, Cmd+Shift+T) are left to the editor. Repo switching adds Shift on top.
 */
export function matchShortcut(e: KeyInfo, isMac: boolean): ShortcutAction | null {
  if (e.altKey) return null;
  const primary = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!primary) return null;
  const plain = isMac ? !e.shiftKey : e.shiftKey;
  switch (e.code) {
    case "KeyT":
      return plain ? "newSession" : null;
    case "KeyO":
      return plain ? "openFolder" : null;
    case "Digit1":
      return plain ? "showTerminal" : null;
    case "Digit2":
      return plain ? "showFile" : null;
    case "KeyW":
      return plain ? "closeTab" : null;
    case "BracketLeft":
      return e.shiftKey ? "previousRepo" : null;
    case "BracketRight":
      return e.shiftKey ? "nextRepo" : null;
    default:
      return null;
  }
}
