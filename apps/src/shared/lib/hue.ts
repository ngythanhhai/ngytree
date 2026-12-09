/** A stable hue (degrees) for a string, snapped to 12 steps so neighbours look distinct. */
export function hueFor(text: string): number {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (Math.abs(h) % 12) * 30 + 15;
}
