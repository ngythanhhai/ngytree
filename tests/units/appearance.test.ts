import { beforeEach, describe, expect, it } from "vitest";
import {
  applyAppearance,
  codeFontOptions,
  DEFAULT_APPEARANCE,
  fontById,
  mixHex,
  paletteById,
  PALETTES,
  useAppearance,
} from "@/shared/config";

describe("appearance settings", () => {
  beforeEach(() => useAppearance.getState().reset());

  it("keeps sizes inside their range, in half pixels", () => {
    const { set } = useAppearance.getState();
    set({ uiSize: 40, codeSize: 2 });
    expect(useAppearance.getState()).toMatchObject({ uiSize: 16, codeSize: 10 });
    set({ codeSize: 14.26 });
    expect(useAppearance.getState().codeSize).toBe(14.5);
    set({ uiSize: Number.NaN });
    expect(useAppearance.getState().uiSize).toBe(DEFAULT_APPEARANCE.uiSize);
  });

  it("shows menu names by default and remembers a switch to icons, until reset", () => {
    expect(useAppearance.getState().menuLabels).toBe("text");
    useAppearance.getState().set({ menuLabels: "icons" });
    expect(useAppearance.getState().menuLabels).toBe("icons");
    useAppearance.getState().set({ uiSize: 14 });
    expect(useAppearance.getState().menuLabels).toBe("icons");
    useAppearance.getState().reset();
    expect(useAppearance.getState().menuLabels).toBe("text");
  });

  it("writes fonts, root size and palette colours as CSS variables", () => {
    const vars: Record<string, string> = {};
    const root = { style: { setProperty: (k: string, v: string) => (vars[k] = v) } } as unknown as HTMLElement;
    applyAppearance({ ...DEFAULT_APPEARANCE, uiSize: 15.5, palette: "black", codeFont: "custom:Fira Code" }, root);
    expect(vars["--ui-root-size"]).toBe(`${(16 * 15.5) / 13}px`);
    expect(vars["--background"]).toBe("#000000");
    expect(vars["--code-font"]).toMatch(/^"Fira Code", /);
    expect(vars["--ui-font"]).toMatch(/^"Geist Variable"/);
  });

  it("falls back to the defaults for unknown ids", () => {
    expect(paletteById("nope")).toBe(PALETTES[0]);
    expect(fontById("nope", "code").name).toBe("JetBrains Mono");
    expect(fontById("custom:", "ui").name).toBe("Geist");
  });

  it("strips quotes from typed font names", () => {
    expect(fontById('custom:Evil", serif', "code").family).toMatch(/^"Evil, serif", /);
  });

  it("derives the editor line height from the size", () => {
    expect(codeFontOptions({ codeFont: "jetbrains-mono", codeSize: 13 }).lineHeight).toBe(20);
  });

  it("mixes colours", () => {
    expect(mixHex("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mixHex("#101216", "#101216", 0.3)).toBe("#101216");
  });
});
