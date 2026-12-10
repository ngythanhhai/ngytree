import * as monaco from "monaco-editor/editor/editor.main.js";
import { mixHex, paletteById, useAppearance, type Palette } from "@/shared/config";

// Monaco 0.58 starts its own web workers (editor, TypeScript, JSON, CSS, HTML), so no setup is needed.

/** The editor theme; surfaces follow the chosen background palette. */
const defineTheme = (p: Palette) =>
  monaco.editor.defineTheme("ngytree", {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": p.background,
      "editor.foreground": "#d9dce2",
      "editorLineNumber.foreground": mixHex(p.background, p.dim, 0.75),
      "editorLineNumber.activeForeground": p.mutedForeground,
      "editor.lineHighlightBackground": mixHex(p.background, p.foreground, 0.035),
      "editor.lineHighlightBorder": "#00000000",
      "editor.selectionBackground": "#66c2ee33",
      "editor.inactiveSelectionBackground": "#66c2ee1a",
      "editor.findMatchBackground": "#e5b56755",
      "editor.findMatchHighlightBackground": "#e5b56730",
      "editorCursor.foreground": "#66c2ee",
      "editorIndentGuide.background1": mixHex(p.background, p.border, 0.6),
      "editorIndentGuide.activeBackground1": p.input,
      "editorWidget.background": p.popover,
      "editorWidget.border": p.input,
      "editorSuggestWidget.background": p.popover,
      "input.background": p.panel,
      "input.border": p.input,
      "inputOption.activeBorder": "#66c2ee",
      "focusBorder": "#66c2ee88",
      "diffEditor.insertedTextBackground": "#7fd18b26",
      "diffEditor.insertedLineBackground": "#7fd18b12",
      "diffEditor.removedTextBackground": "#f0707a2e",
      "diffEditor.removedLineBackground": "#f0707a14",
      "diffEditor.border": p.border,
      "scrollbarSlider.background": "#ffffff12",
      "scrollbarSlider.hoverBackground": "#ffffff22",
      "scrollbarSlider.activeBackground": "#ffffff30",
    },
  });

defineTheme(paletteById(useAppearance.getState().palette));
// Redefining the theme in use repaints every editor.
useAppearance.subscribe((now, before) => {
  if (now.palette === before.palette) return;
  defineTheme(paletteById(now.palette));
  monaco.editor.setTheme("ngytree");
});

// Lets UI tests reach the editors in dev builds.
if (import.meta.env.DEV) (window as unknown as { __monaco: typeof monaco }).__monaco = monaco;

export { monaco };
