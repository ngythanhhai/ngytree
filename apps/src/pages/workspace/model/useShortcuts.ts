import { useEffect } from "react";
import { matchShortcut, type ShortcutAction } from "./shortcut-keys";

export const IS_MAC = navigator.platform.toLowerCase().includes("mac");

export type Shortcuts = Record<ShortcutAction, () => void>;

/** A dialog is open: app shortcuts would act on the window behind it. */
const dialogOpen = () => document.querySelector('[data-slot="dialog-content"], [data-slot="alert-dialog-content"]') !== null;

/** Window-wide shortcuts; see `matchShortcut` for which keys they use. */
export function useShortcuts(actions: Shortcuts) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = matchShortcut(e, IS_MAC);
      if (!action || dialogOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      // A held key would split and unsplit over and over.
      if (e.repeat && action === "toggleSplit") return;
      actions[action]();
    };
    // Capture, so the terminal and the editor do not swallow the key first.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [actions]);
}
