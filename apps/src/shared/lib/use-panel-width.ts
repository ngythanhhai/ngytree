import { useCallback, useRef, useState } from "react";

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * A panel width that the user drags to resize, remembered in localStorage.
 * `edge` is the side of the panel the handle sits on: a handle on the right
 * edge grows the panel when dragged right.
 */
export function usePanelWidth(key: string, initial: number, min: number, max: number, edge: "left" | "right") {
  const storageKey = `ngytree.width.${key}`;
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(storageKey));
    return Number.isFinite(saved) && saved > 0 ? clamp(saved, min, max) : initial;
  });
  const latest = useRef(width);
  latest.current = width;

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = latest.current;
      const sign = edge === "right" ? 1 : -1;
      const move = (ev: PointerEvent) => setWidth(clamp(startWidth + sign * (ev.clientX - startX), min, max));
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        document.body.style.cursor = "";
        localStorage.setItem(storageKey, String(latest.current));
      };
      document.body.style.cursor = "col-resize";
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    },
    [edge, min, max, storageKey],
  );

  return { width, onPointerDown };
}
