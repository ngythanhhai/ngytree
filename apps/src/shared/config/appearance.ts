import { create } from "zustand";
import { persist } from "zustand/middleware";
import { fontById } from "./fonts";
import { paletteById } from "./palettes";

export const UI_SIZE = { min: 11, max: 16, default: 13 } as const;
export const CODE_SIZE = { min: 10, max: 22, default: 13 } as const;

/** How tab-like menus label their entries: with their name, or with an icon only. */
export type MenuLabels = "text" | "icons";

export interface Appearance {
  menuLabels: MenuLabels;
  uiFont: string;
  uiSize: number;
  codeFont: string;
  codeSize: number;
  palette: string;
}

export const DEFAULT_APPEARANCE: Appearance = {
  menuLabels: "text",
  uiFont: "geist",
  uiSize: UI_SIZE.default,
  codeFont: "jetbrains-mono",
  codeSize: CODE_SIZE.default,
  palette: "graphite",
};

const clamp = (n: number, { min, max }: { min: number; max: number }, fallback: number) =>
  Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 2) / 2)) : fallback;

interface AppearanceState extends Appearance {
  set: (patch: Partial<Appearance>) => void;
  reset: () => void;
}

/** How the app looks: fonts, sizes and background. Remembered between runs. */
export const useAppearance = create<AppearanceState>()(
  persist(
    (set) => ({
      ...DEFAULT_APPEARANCE,
      set: (patch) =>
        set((s) => ({
          ...patch,
          uiSize: clamp(patch.uiSize ?? s.uiSize, UI_SIZE, UI_SIZE.default),
          codeSize: clamp(patch.codeSize ?? s.codeSize, CODE_SIZE, CODE_SIZE.default),
        })),
      reset: () => set(DEFAULT_APPEARANCE),
    }),
    {
      name: "ngytree.appearance",
      version: 1,
      partialize: ({ menuLabels, uiFont, uiSize, codeFont, codeSize, palette }) => ({
        menuLabels,
        uiFont,
        uiSize,
        codeFont,
        codeSize,
        palette,
      }),
    },
  ),
);

/** What the terminal and the editor need. Line height follows the size, as the defaults did (13 → 20 px). */
export function codeFontOptions(a: Pick<Appearance, "codeFont" | "codeSize">) {
  return {
    fontFamily: fontById(a.codeFont, "code").family,
    fontSize: a.codeSize,
    lineHeight: Math.round(a.codeSize * 1.54),
  };
}

/** Writes the appearance into CSS variables on <html>, which the theme reads. */
export function applyAppearance(a: Appearance, root: HTMLElement = document.documentElement) {
  const p = paletteById(a.palette);
  const vars: Record<string, string> = {
    "--ui-font": fontById(a.uiFont, "ui").family,
    "--code-font": fontById(a.codeFont, "code").family,
    // Text and spacing are in rem, so the root size scales the whole UI.
    "--ui-root-size": `${(16 * a.uiSize) / UI_SIZE.default}px`,
    "--background": p.background,
    "--panel": p.panel,
    "--card": p.card,
    "--popover": p.popover,
    "--muted": p.popover,
    "--secondary": p.popover,
    "--accent": p.accent,
    "--border": p.border,
    "--input": p.input,
    "--foreground": p.foreground,
    "--card-foreground": p.foreground,
    "--popover-foreground": p.foreground,
    "--secondary-foreground": p.foreground,
    "--accent-foreground": p.foreground,
    "--muted-foreground": p.mutedForeground,
    "--dim": p.dim,
  };
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
}
