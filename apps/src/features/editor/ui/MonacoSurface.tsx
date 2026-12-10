import { useEffect, useImperativeHandle, useRef } from "react";
import { cn } from "@/shared/lib";
import { codeFontOptions, useAppearance } from "@/shared/config";
import { onModelRelease } from "../model/documents";
import { monaco } from "../model/monaco";

type Model = ReturnType<typeof monaco.editor.createModel>;
type CodeEditor = ReturnType<typeof monaco.editor.create>;
type DiffEditor = ReturnType<typeof monaco.editor.createDiffEditor>;
type ViewState = ReturnType<CodeEditor["saveViewState"]>;

export interface SurfaceHandle {
  /** Opens Monaco's find widget (regex, case and whole-word toggles included). */
  find: () => void;
  /** Opens find and replace. */
  replace: () => void;
  focus: () => void;
  /** Puts the cursor at a place (1-based) and scrolls it into the middle of the view. */
  reveal: (line: number, column: number) => boolean;
}

interface Props {
  mode: "editor" | "diff";
  model: Model | null;
  /** The committed version, for the diff's left side. */
  original: Model | null;
  readOnly: boolean;
  onSave: () => void;
  onCursor: (line: number, column: number) => void;
  ref?: React.Ref<SurfaceHandle>;
}

const BASE_OPTIONS = {
  theme: "ngytree",
  fontLigatures: false,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  automaticLayout: true,
  smoothScrolling: true,
  renderWhitespace: "selection",
  padding: { top: 8, bottom: 8 },
  fixedOverflowWidgets: true,
  quickSuggestions: false,
  suggestOnTriggerCharacters: false,
  wordBasedSuggestions: "off",
  parameterHints: { enabled: false },
  stickyScroll: { enabled: false },
  // Full-width CJK punctuation is normal in this app's files; do not flag it.
  unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false, nonBasicASCII: false },
  find: { addExtraSpaceOnTop: false, seedSearchStringFromSelection: "selection", autoFindInSelection: "multiline" },
} as const;

/** Hosts one code editor and one diff editor and shows whichever `mode` asks for. */
export function MonacoSurface({ mode, model, original, readOnly, onSave, onCursor, ref }: Props) {
  const editorEl = useRef<HTMLDivElement>(null);
  const diffEl = useRef<HTMLDivElement>(null);
  const editor = useRef<CodeEditor | null>(null);
  const diff = useRef<DiffEditor | null>(null);
  const viewStates = useRef(new Map<Model, ViewState>());
  const shownModel = useRef<Model | null>(null);

  // Handlers change every render; the editors are created once and read the latest.
  const handlers = useRef({ onSave, onCursor });
  handlers.current = { onSave, onCursor };

  useEffect(() => {
    if (!editorEl.current || !diffEl.current) return;
    const font = codeFontOptions(useAppearance.getState());
    const code = monaco.editor.create(editorEl.current, { ...BASE_OPTIONS, ...font, model: null });
    const compare = monaco.editor.createDiffEditor(diffEl.current, {
      ...BASE_OPTIONS,
      ...font,
      renderSideBySide: true,
      originalEditable: false,
      ignoreTrimWhitespace: false,
      useInlineViewWhenSpaceIsLimited: true,
    });
    for (const ed of [code, compare.getModifiedEditor()]) {
      ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => handlers.current.onSave());
      ed.onDidChangeCursorPosition((e) => handlers.current.onCursor(e.position.lineNumber, e.position.column));
    }
    editor.current = code;
    diff.current = compare;
    // Font settings apply to open editors straight away.
    const unsubscribe = useAppearance.subscribe((now, before) => {
      if (now.codeFont === before.codeFont && now.codeSize === before.codeSize) return;
      const next = codeFontOptions(now);
      code.updateOptions(next);
      compare.updateOptions(next);
      // Monaco caches glyph widths per font; measure again for the new one.
      void document.fonts.ready.then(() => monaco.editor.remeasureFonts());
    });
    return () => {
      unsubscribe();
      compare.setModel(null);
      code.dispose();
      compare.dispose();
      editor.current = null;
      diff.current = null;
      shownModel.current = null;
    };
  }, []);

  // A model about to be disposed must leave both editors first.
  useEffect(
    () =>
      onModelRelease((released) => {
        if (shownModel.current === released) {
          editor.current?.setModel(null);
          shownModel.current = null;
        }
        const pair = diff.current?.getModel();
        if (pair && (pair.original === released || pair.modified === released)) diff.current?.setModel(null);
        viewStates.current.delete(released);
      }),
    [],
  );

  useEffect(() => {
    const code = editor.current;
    if (!code) return;
    const previous = shownModel.current;
    if (previous && previous !== model) viewStates.current.set(previous, code.saveViewState());
    code.setModel(model);
    shownModel.current = model;
    const saved = model && viewStates.current.get(model);
    if (saved) code.restoreViewState(saved);
  }, [model]);

  useEffect(() => {
    diff.current?.setModel(model && original ? { original, modified: model } : null);
  }, [model, original]);

  useEffect(() => {
    editor.current?.updateOptions({ readOnly });
    diff.current?.updateOptions({ readOnly, originalEditable: false });
  }, [readOnly]);

  useEffect(() => {
    // Both hosts are always mounted; make sure the visible one measures itself.
    if (mode === "diff") diff.current?.layout();
    else editor.current?.layout();
  }, [mode]);

  const active = () => (mode === "diff" ? diff.current?.getModifiedEditor() : editor.current);
  const run = (action: string) => {
    const ed = active();
    if (!ed) return;
    ed.focus();
    // Replace is gated on editor focus, which Monaco registers just after this call.
    requestAnimationFrame(() => void ed.getAction(action)?.run());
  };

  useImperativeHandle(ref, () => ({
    find: () => run("actions.find"),
    replace: () => run("editor.action.startFindReplaceAction"),
    focus: () => active()?.focus(),
    reveal: (line, column) => {
      const ed = active();
      if (!ed) return false;
      ed.setPosition({ lineNumber: line, column });
      ed.revealLineInCenter(line);
      ed.focus();
      return true;
    },
  }));

  return (
    <div className="absolute inset-0">
      <div ref={editorEl} className={cn("absolute inset-0", mode !== "editor" && "hidden")} />
      <div ref={diffEl} className={cn("absolute inset-0", mode !== "diff" && "hidden")} />
    </div>
  );
}
