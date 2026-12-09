import * as monaco from "monaco-editor/esm/vs/editor/editor.main.js";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker.js?worker";

// Only the core worker is bundled: syntax highlighting needs no language service.
(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};

monaco.editor.defineTheme("ngytree", {
  base: "vs-dark",
  inherit: true,
  rules: [],
  colors: {
    "editor.background": "#101216",
    "editor.foreground": "#d9dce2",
    "editorLineNumber.foreground": "#4a5160",
    "editorLineNumber.activeForeground": "#9aa3b2",
    "editor.lineHighlightBackground": "#161a20",
    "editor.lineHighlightBorder": "#00000000",
    "editor.selectionBackground": "#66c2ee33",
    "editor.inactiveSelectionBackground": "#66c2ee1a",
    "editor.findMatchBackground": "#e5b56755",
    "editor.findMatchHighlightBackground": "#e5b56730",
    "editorCursor.foreground": "#66c2ee",
    "editorIndentGuide.background1": "#1e232b",
    "editorIndentGuide.activeBackground1": "#343b47",
    "editorWidget.background": "#1a1e25",
    "editorWidget.border": "#2c323c",
    "editorSuggestWidget.background": "#1a1e25",
    "input.background": "#13161b",
    "input.border": "#2c323c",
    "inputOption.activeBorder": "#66c2ee",
    "focusBorder": "#66c2ee88",
    "diffEditor.insertedTextBackground": "#7fd18b26",
    "diffEditor.insertedLineBackground": "#7fd18b12",
    "diffEditor.removedTextBackground": "#f0707a2e",
    "diffEditor.removedLineBackground": "#f0707a14",
    "diffEditor.border": "#262b34",
    "scrollbarSlider.background": "#ffffff12",
    "scrollbarSlider.hoverBackground": "#ffffff22",
    "scrollbarSlider.activeBackground": "#ffffff30",
  },
});

export { monaco };
