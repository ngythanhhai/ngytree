import { useEffect } from "react";
import { matchShortcut, type ShortcutAction } from "./shortcut-keys";

const IS_MAC = navigator.platform.toLowerCase().includes("mac");

export type Shortcuts = Record<ShortcutAction, () => void>;

/** Window-wide shortcuts; see `matchShortcut` for which keys they use. */
export function useShortcuts(actions: Shortcuts) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = matchShortcut(e, IS_MAC);
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      actions[action]();
    };
    // Capture, so the terminal and the editor do not swallow the key first.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [actions]);
}
