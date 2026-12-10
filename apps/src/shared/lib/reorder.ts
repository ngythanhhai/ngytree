import { useRef, useState } from "react";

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
 * Drag to reorder the items of a horizontal row, with pointer events: the
 * webview's own drag and drop belongs to Tauri, which takes it for file drops.
 * Spread `itemProps(key)` on each item and attach `rowRef` to the row. `keys`
 * is the current order; a drop that would not change it does nothing.
 */
export function useReorder(keys: readonly string[], onMove: (key: string, spot: DropSpot) => void) {
  const rowRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ key: string; x: number; pointerId: number; dragging: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [drag, setDrag] = useState<({ key: string } & DropSpot) | null>(null);

  const changes = (key: string, spot: DropSpot) =>
    moveItem(keys, key, spot.target, spot.after).some((k, i) => k !== keys[i]);

  const spotAt = (x: number) => {
    const items = [...(rowRef.current?.querySelectorAll<HTMLElement>("[data-reorder-key]") ?? [])].map((el) => {
      const rect = el.getBoundingClientRect();
      return { key: el.dataset.reorderKey!, left: rect.left, width: rect.width };
    });
    return dropSpotAt(items, x);
  };

  const itemProps = (key: string) => ({
    "data-reorder-key": key,
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      // Only the main button, and not on the item's own buttons (close).
      if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
      press.current = { key, x: e.clientX, pointerId: e.pointerId, dragging: false };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const p = press.current;
      if (!p || p.pointerId !== e.pointerId) return;
      if (!p.dragging) {
        if (Math.abs(e.clientX - p.x) < DRAG_THRESHOLD_PX) return;
        p.dragging = true;
        // Keep getting moves, and the release, even when the pointer leaves the item.
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      const spot = spotAt(e.clientX);
      setDrag(spot ? { key: p.key, ...spot } : null);
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const p = press.current;
      press.current = null;
      if (!p?.dragging) return;
      // The release ends a drag, not a click on the item.
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false), 0);
      setDrag(null);
      const spot = spotAt(e.clientX);
      if (spot && changes(p.key, spot)) onMove(p.key, spot);
    },
    onPointerCancel: () => {
      press.current = null;
      setDrag(null);
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
  });

  /** Which side of `key` shows the drop marker, and whether `key` is the one being dragged. */
  const dropState = (key: string) => ({
    dragging: drag?.key === key,
    // No marker where the item would not move, such as right next to itself.
    dropSide: drag && drag.target === key && changes(drag.key, drag) ? (drag.after ? ("after" as const) : ("before" as const)) : undefined,
  });

  return { rowRef, itemProps, dropState };
}
