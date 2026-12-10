/** Decelerates hard at the end, so a long slide reads as one calm movement. */
export const SLIDE_EASE = "cubic-bezier(0.2, 0, 0, 1)";

const MIN_MS = 200;
const MAX_MS = 520;
/** Heights past this are mostly off screen; sliding them longer only feels slow. */
const MAX_PX = 640;

/** How long a height change of `px` pixels slides: short for a few rows, longer for a long list. */
export function slideDuration(px: number): number {
  const distance = Math.min(Math.abs(px), MAX_PX);
  return Math.round(MIN_MS + ((MAX_MS - MIN_MS) * distance) / MAX_PX);
}
