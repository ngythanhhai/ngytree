import { useEffect } from "react";

const IS_MAC = navigator.platform.toLowerCase().includes("mac");

export interface Shortcuts {
  newSession: () => void;
  openFolder: () => void;
  showTerminal: () => void;
  showFile: () => void;
  previousRepo: () => void;
  nextRepo: () => void;
}

/**
 * Window-wide shortcuts. On macOS they use Cmd, which a terminal never needs, so
 * Ctrl keys still reach the shell. Elsewhere they use Ctrl+Shift for the same reason.
 */
export function useShortcuts(actions: Shortcuts) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && e.shiftKey;
      if (!mod || e.altKey) return;
      let handled = true;
      switch (e.code) {
        case "KeyT":
          actions.newSession();
          break;
        case "KeyO":
          actions.openFolder();
          break;
        case "Digit1":
          actions.showTerminal();
          break;
        case "Digit2":
          actions.showFile();
          break;
        case "BracketLeft":
          if (IS_MAC && e.shiftKey) actions.previousRepo();
          else handled = false;
          break;
        case "BracketRight":
          if (IS_MAC && e.shiftKey) actions.nextRepo();
          else handled = false;
          break;
        default:
          handled = false;
      }
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    // Capture, so the terminal and the editor do not swallow the key first.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [actions]);
}
