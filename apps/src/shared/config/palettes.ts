/** The surface colours a background preset sets. Text accents (added, modified...) stay the same. */
export interface Palette {
  id: string;
  name: string;
  background: string;
  panel: string;
  card: string;
  popover: string;
  accent: string;
  border: string;
  input: string;
  foreground: string;
  mutedForeground: string;
  dim: string;
}

export const PALETTES: readonly Palette[] = [
  {
    id: "graphite",
    name: "Graphite",
    background: "#101216",
    panel: "#13161b",
    card: "#14171c",
    popover: "#1a1e25",
    accent: "#222731",
    border: "#262b34",
    input: "#2c323c",
    foreground: "#e6e8ec",
    mutedForeground: "#8b93a1",
    dim: "#5b6372",
  },
  {
    id: "midnight",
    name: "Midnight",
    background: "#0b1020",
    panel: "#0e1426",
    card: "#10172b",
    popover: "#151d35",
    accent: "#1c2642",
    border: "#1f2a45",
    input: "#26324f",
    foreground: "#e3e8f4",
    mutedForeground: "#8792ad",
    dim: "#56617d",
  },
  {
    id: "black",
    name: "Black",
    background: "#000000",
    panel: "#0a0a0b",
    card: "#0c0c0e",
    popover: "#151518",
    accent: "#1d1d21",
    border: "#1f1f23",
    input: "#2a2a2f",
    foreground: "#e8e8ea",
    mutedForeground: "#8c8c94",
    dim: "#5c5c63",
  },
  {
    id: "ember",
    name: "Ember",
    background: "#15110e",
    panel: "#1a1512",
    card: "#1c1714",
    popover: "#231d19",
    accent: "#2d2520",
    border: "#302822",
    input: "#3a3029",
    foreground: "#ece6e0",
    mutedForeground: "#a0948a",
    dim: "#6b6058",
  },
  {
    id: "forest",
    name: "Forest",
    background: "#0f1412",
    panel: "#121916",
    card: "#141b18",
    popover: "#19221e",
    accent: "#212c27",
    border: "#24302a",
    input: "#2c3a33",
    foreground: "#e2eae6",
    mutedForeground: "#8a9a92",
    dim: "#59675f",
  },
  {
    id: "slate",
    name: "Slate",
    background: "#1e2228",
    panel: "#22272e",
    card: "#242a31",
    popover: "#2a3038",
    accent: "#323943",
    border: "#353c47",
    input: "#3d4551",
    foreground: "#e8ebef",
    mutedForeground: "#98a1ad",
    dim: "#66707d",
  },
];

export const paletteById = (id: string): Palette => PALETTES.find((p) => p.id === id) ?? PALETTES[0];

/** Mixes two `#rrggbb` colours; `t` = 0 gives `a`, 1 gives `b`. */
export function mixHex(a: string, b: string, t: number): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return (
    "#" +
    [0, 1, 2]
      .map((i) => Math.round(channel(a, i) * (1 - t) + channel(b, i) * t))
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
  );
}
