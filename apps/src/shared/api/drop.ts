import { getCurrentWebview } from "@tauri-apps/api/webview";

/** Files dragged in from outside the app (Finder, say), as the webview reports them. */
export interface FileDragHandlers {
  /** The pointer moved over the window with files, at a point in CSS pixels. */
  over?: (point: { x: number; y: number }) => void;
  drop: (paths: string[], point: { x: number; y: number }) => void;
  /** The files left the window or the drag ended without a drop. */
  leave?: () => void;
}

const IS_MAC = navigator.platform.toLowerCase().includes("mac");

/**
 * Listens for files dragged onto the window. Returns a function that stops listening.
 *
 * Positions come in CSS pixels. Tauri types them as physical pixels, but on macOS wry
 * passes the view's own coordinates (points) through unscaled, so only other systems are divided.
 */
export async function onFileDrag(handlers: FileDragHandlers): Promise<() => void> {
  // Read per event: the window can move to a display with another scale.
  const point = (p: { x: number; y: number }) => {
    const scale = IS_MAC ? 1 : window.devicePixelRatio;
    return { x: p.x / scale, y: p.y / scale };
  };
  return getCurrentWebview().onDragDropEvent((event) => {
    const e = event.payload;
    if (e.type === "enter" || e.type === "over") handlers.over?.(point(e.position));
    else if (e.type === "drop") handlers.drop(e.paths, point(e.position));
    else handlers.leave?.();
  });
}
