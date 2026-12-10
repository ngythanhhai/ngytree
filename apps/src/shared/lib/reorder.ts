import { useEffect, useRef, useState } from "react";

/**
 * `list` with `item` moved next to `target`: just before it, or just after it
 * with `after`. Unchanged when either is missing or they are the same.
 */
export function moveItem<T>(list: readonly T[], item: T, target: T, after: boolean): T[] {
  if (item === target || !list.includes(item) || !list.includes(target)) return [...list];
  const rest = list.filter((x) => x !== item);
  const index = rest.indexOf(target) + (after ? 1 : 0);
  return [...rest.slice(0, index), item, ...rest.slice(index)];
}

/** Where a dragged item would land: next to `target`, before or after it. */
export interface DropSpot {
  target: string;
  after: boolean;
}

/** The pointer has to travel this far before a press becomes a drag, so clicks stay clicks. */
const DRAG_THRESHOLD_PX = 5;
/** Near this close to an edge of the row, a drag scrolls the row. */
const EDGE_PX = 28;
const SCROLL_STEP_PX = 12;

/**
 * The drop spot for a pointer at `x`, given the items' horizontal extents in
 * order: before the first item whose middle is right of `x`, else after the last.
 */
export function dropSpotAt(items: readonly { key: string; left: number; width: number }[], x: number): DropSpot | null {
  if (!items.length) return null;
  for (const it of items) if (x < it.left + it.width / 2) return { target: it.key, after: false };
  return { target: items[items.length - 1].key, after: true };
}

/**
 * Press, drag and release of one item, without the DOM. A press becomes a drag
 * once the pointer travels `DRAG_THRESHOLD_PX`; a move with the button no
 * longer held ends the press, so a release that was never seen cannot leave a
 * drag waiting for the next hover.
 */
export function createDragTracker() {
  let press: { key: string; x: number; dragging: boolean } | null = null;
  return {
    down(key: string, x: number) {
      press = { key, x, dragging: false };
    },
    /** The key being dragged, or null while it is only a press (or nothing). */
    move(x: number, held: boolean): string | null {
      if (!press) return null;
      if (!held) {
        press = null;
        return null;
      }
      if (!press.dragging && Math.abs(x - press.x) < DRAG_THRESHOLD_PX) return null;
      press.dragging = true;
      return press.key;
    },
    /** Ends the press; the dragged key when it was a drag, else null (a click). */
    up(): string | null {
      const p = press;
      press = null;
      return p?.dragging ? p.key : null;
    },
    cancel() {
      press = null;
    },
  };
}

/**
 * Drag to reorder the items of a horizontal row, with pointer events: the
 * webview's own drag and drop belongs to Tauri, which takes it for file drops.
 * Spread `itemProps(key)` on each item and attach `rowRef` to the row. `keys`
 * is the current order; a drop that would not change it does nothing. After
 * the press, moves and the release are followed on the window, so they count
 * wherever the pointer goes; Escape or leaving the window cancels the drag.
 * `moveBy(key, -1 | 1)` moves an item one place, for the keyboard.
 */
export function useReorder(keys: readonly string[], onMove: (key: string, spot: DropSpot) => void) {
  const rowRef = useRef<HTMLDivElement>(null);
  const tracker = useRef(createDragTracker()).current;
  const suppressClick = useRef(false);
  const [drag, setDrag] = useState<({ key: string } & DropSpot) | null>(null);
  // Window listeners outlive the render that added them: read the latest props through refs.
  const latest = useRef({ keys, onMove });
  latest.current = { keys, onMove };
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const changes = (key: string, spot: DropSpot) => {
    const order = latest.current.keys;
    return moveItem(order, key, spot.target, spot.after).some((k, i) => k !== order[i]);
  };

  const spotAt = (x: number) => {
    const items = [...(rowRef.current?.querySelectorAll<HTMLElement>("[data-reorder-key]") ?? [])].map((el) => {
      const rect = el.getBoundingClientRect();
      return { key: el.dataset.reorderKey!, left: rect.left, width: rect.width };
    });
    return dropSpotAt(items, x);
  };

  /** Scrolls the row while the pointer is near one of its edges, so off-screen spots can be reached. */
  const scrollNearEdge = (x: number) => {
    const row = rowRef.current;
    if (!row) return;
    const rect = row.getBoundingClientRect();
    if (x < rect.left + EDGE_PX) row.scrollLeft -= SCROLL_STEP_PX;
    else if (x > rect.right - EDGE_PX) row.scrollLeft += SCROLL_STEP_PX;
  };

  const follow = () => {
    stop.current?.();
    const end = () => {
      stop.current?.();
      setDrag(null);
    };
    const onPointerMove = (e: PointerEvent) => {
      const key = tracker.move(e.clientX, (e.buttons & 1) === 1);
      if (key === null) {
        // Not dragging (yet), or the button went up unseen: no marker either way.
        setDrag(null);
        return;
      }
      scrollNearEdge(e.clientX);
      const spot = spotAt(e.clientX);
      setDrag(spot ? { key, ...spot } : null);
    };
    const onPointerUp = (e: PointerEvent) => {
      const key = tracker.up();
      end();
      if (key === null) return;
      // The release ends a drag, not a click on the item it lands on.
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false), 0);
      const spot = spotAt(e.clientX);
      if (spot && changes(key, spot)) latest.current.onMove(key, spot);
    };
    const onCancel = () => {
      tracker.cancel();
      end();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onCancel);
    stop.current = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onCancel);
      stop.current = null;
    };
  };

  const itemProps = (key: string) => ({
    "data-reorder-key": key,
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      // Only the main button, and not on the item's own buttons (close).
      if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
      tracker.down(key, e.clientX);
      setDrag(null);
      follow();
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
  });

  const moveBy = (key: string, delta: -1 | 1) => {
    const order = latest.current.keys;
    const target = order[order.indexOf(key) + delta];
    if (target !== undefined && order.includes(key)) latest.current.onMove(key, { target, after: delta > 0 });
  };

  /** Which side of `key` shows the drop marker, and whether `key` is the one being dragged. */
  const dropState = (key: string) => ({
    dragging: drag?.key === key,
    // No marker where the item would not move, such as right next to itself.
    dropSide: drag && drag.target === key && changes(drag.key, drag) ? (drag.after ? ("after" as const) : ("before" as const)) : undefined,
  });

  return { rowRef, itemProps, dropState, moveBy };
}
