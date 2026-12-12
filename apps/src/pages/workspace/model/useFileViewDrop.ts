import { useEffect, useState } from "react";
import { onFileDrag } from "@/shared/api";

/** Whether the point is over the File view, which `WorkspacePage` marks with `data-file-view`. */
const overFileView = (x: number, y: number) => document.elementFromPoint(x, y)?.closest("[data-file-view]") != null;

/**
 * Files dragged in from Finder and dropped on the File view (the editor, or an image or video
 * shown there) are handed to `onDrop`. Returns whether files are over the view, to outline it.
 * A hidden view never matches, since it is not under the pointer.
 */
export function useFileViewDrop(enabled: boolean, onDrop: (paths: string[]) => void): boolean {
  const [over, setOver] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let stop: (() => void) | undefined;
    void onFileDrag({
      over: ({ x, y }) => setOver(overFileView(x, y)),
      drop: (paths, { x, y }) => {
        setOver(false);
        if (overFileView(x, y)) onDrop(paths);
      },
      leave: () => setOver(false),
    })
      .then((unlisten) => {
        if (stopped) unlisten();
        else stop = unlisten;
      })
      .catch(() => {});
    return () => {
      stopped = true;
      stop?.();
      setOver(false);
    };
  }, [enabled, onDrop]);

  return over;
}
