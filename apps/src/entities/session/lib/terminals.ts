import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import { errorMessage, logOnce } from "@/shared/api";
import { codeFontOptions, paletteById, useAppearance, type Palette } from "@/shared/config";
import { sessionResize, sessionWrite } from "../api/pty";
import { useLinkMenu } from "../model/link-menu";
import { useSessions } from "../model/store";

/** One xterm instance per session. They live outside React so scrollback survives tab switches. */
export interface TerminalEntry {
  term: Terminal;
  fit: FitAddon;
  /** The element xterm was opened into, once mounted. */
  host: HTMLElement | null;
}

const entries = new Map<number, TerminalEntry>();
/** Output that arrived before its terminal existed (the shell prints right after spawn). */
const pending = new Map<number, { chunks: Uint8Array[]; bytes: number }>();
/**
 * Output waiting for a terminal is capped: a session nobody creates a terminal
 * for (one left over from before a reload, say) must not grow memory forever.
 */
const MAX_PENDING_BYTES = 1024 * 1024;
/** Sessions with output waiting: only ones being started, so a few are plenty. */
const MAX_PENDING_SESSIONS = 16;
/** Sessions closed in the UI whose process has not reported its exit yet. */
const closed = new Set<number>();

/** Terminal colours: the background follows the chosen palette, the ANSI colours stay. */
export const terminalTheme = (palette: Palette) => ({
  background: palette.background,
  foreground: "#d9dce2",
  cursor: "#66c2ee",
  cursorAccent: palette.background,
  selectionBackground: "#66c2ee40",
  // The scrollbar is as thin and soft as the ones in the rest of the app (the foreground at 14%, 26%, 40%).
  scrollbarSliderBackground: "#d9dce224",
  scrollbarSliderHoverBackground: "#d9dce242",
  scrollbarSliderActiveBackground: "#d9dce266",
  black: "#1c2027",
  red: "#f0707a",
  green: "#7fd18b",
  yellow: "#e5b567",
  blue: "#6aa8f0",
  magenta: "#e87ad0",
  cyan: "#66c2ee",
  white: "#d9dce2",
  brightBlack: "#5b6372",
  brightRed: "#ff8f98",
  brightGreen: "#9be3a5",
  brightYellow: "#f2cb8a",
  brightBlue: "#8fbfff",
  brightMagenta: "#f39ae0",
  brightCyan: "#8fd8f7",
  brightWhite: "#f4f6f9",
});

/** xterm takes the line height as a multiple of the font size. */
function terminalFont() {
  const { fontFamily, fontSize, lineHeight } = codeFontOptions(useAppearance.getState());
  return { fontFamily, fontSize, lineHeight: lineHeight / fontSize };
}

// Settings changes reach terminals that are already open.
useAppearance.subscribe((now, before) => {
  const fontChanged = now.codeFont !== before.codeFont || now.codeSize !== before.codeSize;
  const paletteChanged = now.palette !== before.palette;
  if (!fontChanged && !paletteChanged) return;
  for (const { term, fit, host } of entries.values()) {
    if (fontChanged) Object.assign(term.options, terminalFont());
    if (paletteChanged) term.options.theme = terminalTheme(paletteById(now.palette));
    // A hidden terminal measures zero; it fits itself when shown.
    if (fontChanged && host?.offsetParent) fit.fit();
  }
});

/** ESC + CR: what a terminal with Option as Meta sends for Option+Enter. */
export const NEWLINE_SEQUENCE = "\x1b\r";

/**
 * Bytes to send instead of xterm's own for a key, or null to let xterm handle it.
 * xterm sends a plain CR for Shift+Enter and Option+Enter, so Claude Code (and
 * similar prompts) would submit. They read ESC + CR as "new line" instead; zsh
 * inserts a line break into the command being typed.
 */
export function keySequence(e: Pick<KeyboardEvent, "key" | "shiftKey" | "altKey" | "metaKey" | "ctrlKey" | "isComposing">): string | null {
  if (e.key !== "Enter" || e.isComposing || e.metaKey || e.ctrlKey) return null;
  return e.shiftKey || e.altKey ? NEWLINE_SEQUENCE : null;
}

/**
 * How far the wheel scrolls, as a multiple of xterm's own step: its default of 1
 * feels slow next to the rest of the app.
 */
const SCROLL_SENSITIVITY = 2;

/**
 * A click on a link opens a menu (open in the browser, or copy) only with Cmd or Ctrl held,
 * like in other terminals: a plain click selects text or focuses the terminal.
 */
export function openLinkMenu(
  id: number,
  e: Pick<MouseEvent, "metaKey" | "ctrlKey" | "clientX" | "clientY">,
  uri: string,
) {
  if (!e.metaKey && !e.ctrlKey) return;
  useLinkMenu.getState().show({ id, uri, x: e.clientX, y: e.clientY });
}

/**
 * Opens `entry`'s terminal in `host`. The WebGL renderer draws it: xterm's default
 * one builds a DOM element per cell, which scrolls and redraws slowly under the output
 * of an agent. Where WebGL is missing, or its context is lost (a browser keeps only
 * so many), the terminal goes back to the DOM renderer.
 */
export function mountTerminal(entry: TerminalEntry, host: HTMLElement, newRenderer: () => WebglAddon = () => new WebglAddon()) {
  entry.term.open(host);
  entry.host = host;
  try {
    const gl = newRenderer();
    gl.onContextLoss(() => gl.dispose());
    entry.term.loadAddon(gl);
  } catch (e) {
    logOnce("warn", `WebGL is not available for the terminal, using the slower renderer: ${errorMessage(e)}`);
  }
}

export function createTerminal(id: number): TerminalEntry {
  const term = new Terminal({
    ...terminalFont(),
    cursorBlink: true,
    scrollback: 10000,
    scrollSensitivity: SCROLL_SENSITIVITY,
    allowProposedApi: true,
    theme: terminalTheme(paletteById(useAppearance.getState().palette)),
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new WebLinksAddon((e, uri) => openLinkMenu(id, e, uri)));
  term.onData((data) => void sessionWrite(id, data).catch(() => {}));
  term.attachCustomKeyEventHandler((e) => {
    const sequence = keySequence(e);
    if (sequence === null) return true;
    if (e.type === "keydown") void sessionWrite(id, sequence).catch(() => {});
    // Swallow keypress and keyup too, or xterm sends its own Enter after ours.
    e.preventDefault();
    return false;
  });
  term.onResize(({ cols, rows }) => void sessionResize(id, cols, rows).catch(() => {}));
  term.onTitleChange((raw) => {
    // Agents rewrite the title often (spinners); only a real change re-renders.
    const title = raw.trim() || null;
    const { sessions, patch } = useSessions.getState();
    if (sessions.find((s) => s.id === id)?.title !== title) patch(id, { title });
  });

  const entry: TerminalEntry = { term, fit, host: null };
  entries.set(id, entry);
  for (const chunk of pending.get(id)?.chunks ?? []) term.write(chunk);
  pending.delete(id);
  return entry;
}

export const getTerminal = (id: number) => entries.get(id);

/**
 * Types `text` into a terminal as a paste, so a shell or agent that asked for bracketed
 * paste gets it as one block, and gives the terminal the keyboard.
 */
export function pasteIntoTerminal(id: number, text: string) {
  const entry = entries.get(id);
  if (!entry || !text) return;
  entry.term.paste(text);
  entry.term.focus();
}

export function disposeTerminal(id: number) {
  closed.add(id);
  pending.delete(id);
  entries.get(id)?.term.dispose();
  entries.delete(id);
}

export function writeOutput(id: number, base64: string) {
  if (closed.has(id)) return;
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const entry = entries.get(id);
  if (entry) {
    entry.term.write(bytes);
    return;
  }
  if (!pending.has(id) && pending.size >= MAX_PENDING_SESSIONS) pending.delete(pending.keys().next().value!);
  const queue = pending.get(id) ?? { chunks: [], bytes: 0 };
  queue.chunks.push(bytes);
  queue.bytes += bytes.length;
  // Keep the newest output: drop the oldest chunks over the cap.
  while (queue.bytes > MAX_PENDING_BYTES && queue.chunks.length > 1) queue.bytes -= queue.chunks.shift()!.length;
  pending.set(id, queue);
}

/**
 * Called when a session's process is gone. Returns true when the UI had already
 * closed it, so its exit needs no handling. Output of a session not added yet
 * stays: a shell that dies at once still shows why when its terminal opens.
 */
export function forgetEnded(id: number): boolean {
  if (!closed.delete(id)) return false;
  pending.delete(id);
  return true;
}
