import { useEffect, useState } from "react";
import { pasteIntoTerminal, useSessions } from "@/entities/session";
import { onFileDrag } from "@/shared/api";
import { pastePaths } from "@/shared/lib";

/** The terminal under a point, from the `data-terminal-id` its view carries; hidden ones never match. */
function terminalAt(x: number, y: number): number | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-terminal-id]");
  const id = el ? Number(el.dataset.terminalId) : NaN;
  return Number.isInteger(id) ? id : null;
}

/**
 * Files dragged in from Finder and dropped on a terminal are typed into it as
 * shell-quoted paths, like Terminal.app does. Returns the terminal the files are over, to highlight.
 */
export function useFileDrop(repoId: string | null): number | null {
  const enabled = repoId !== null;
  const [over, setOver] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let stop: (() => void) | undefined;
    void onFileDrag({
      over: ({ x, y }) => setOver(terminalAt(x, y)),
      drop: (paths, { x, y }) => {
        setOver(null);
        const id = terminalAt(x, y);
        if (id === null) return;
        // A drop is no click, so the pane that took it becomes the focused one here.
        if (repoId) useSessions.getState().setActive(repoId, id);
        pasteIntoTerminal(id, pastePaths(paths));
      },
      leave: () => setOver(null),
    })
      .then((unlisten) => {
        if (stopped) unlisten();
        else stop = unlisten;
      })
      .catch(() => {});
    return () => {
      stopped = true;
      stop?.();
      setOver(null);
    };
  }, [enabled, repoId]);

  return over;
}
