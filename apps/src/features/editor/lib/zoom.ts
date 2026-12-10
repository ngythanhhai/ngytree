export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 32;

/** The stops zoom in and zoom out move between. */
const STOPS = [0.05, 0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32];

export const clampZoom = (scale: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));

/** The next stop above (`1`) or below (`-1`) `scale`; a scale between stops goes to the nearest one that way. */
export function stepZoom(scale: number, direction: 1 | -1): number {
  const next = direction > 0 ? STOPS.find((s) => s > scale * 1.001) : [...STOPS].reverse().find((s) => s < scale * 0.999);
  return next ?? (direction > 0 ? MAX_ZOOM : MIN_ZOOM);
}

/**
 * The scale that fits a `width` × `height` image in a `boxWidth` × `boxHeight` box.
 * Only a vector image is enlarged: it stays sharp, while a small bitmap would blur.
 */
export function fitScale(width: number, height: number, boxWidth: number, boxHeight: number, vector = false): number {
  if (width <= 0 || height <= 0 || boxWidth <= 0 || boxHeight <= 0) return 1;
  const fit = Math.min(boxWidth / width, boxHeight / height);
  return clampZoom(vector ? fit : Math.min(1, fit));
}
