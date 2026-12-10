export type ShortcutAction =
  | "newSession"
  | "openFolder"
  | "showTerminal"
  | "showFile"
  | "closeTab"
  | "toggleLeft"
  | "toggleRight"
  | "openSettings"
  | "previousRepo"
  | "nextRepo"
  | "toggleSplit"
  | "quickOpen"
  | "searchFiles";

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
    case "KeyB":
      // Cmd+B and Cmd+Shift+B on macOS. Elsewhere Ctrl+Shift+B is the plain combo and
      // a bare Ctrl+B belongs to the shell, so the right sidebar has no key there.
      if (plain) return "toggleLeft";
      return isMac ? "toggleRight" : null;
    case "Backslash":
      return plain ? "toggleSplit" : null;
    case "KeyP":
      return plain ? "quickOpen" : null;
    case "KeyF":
      // Shift on every system: Cmd+F and Ctrl+F stay with the editor's own find.
      return e.shiftKey ? "searchFiles" : null;
    case "Comma":
      return plain ? "openSettings" : null;
    case "BracketLeft":
      return e.shiftKey ? "previousRepo" : null;
    case "BracketRight":
      return e.shiftKey ? "nextRepo" : null;
    default:
      return null;
  }
}
