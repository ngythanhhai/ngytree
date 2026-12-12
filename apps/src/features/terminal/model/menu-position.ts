/** Space kept between the menu and the window's edge. */
const EDGE = 8;
/** How far under the pointer the menu starts. */
const BELOW = 14;

/**
 * Where a menu of `size` goes for a click at (`x`, `y`): just under the pointer, moved left
 * to stay inside the window, and above the pointer when it would not fit below.
 */
export function menuPosition(
  x: number,
  y: number,
  size: { width: number; height: number },
  win: { width: number; height: number },
): { left: number; top: number } {
  const left = Math.max(EDGE, Math.min(x, win.width - size.width - EDGE));
  const below = y + BELOW;
  const top = below + size.height + EDGE > win.height ? Math.max(EDGE, y - size.height - 10) : below;
  return { left, top };
}
