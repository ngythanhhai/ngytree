/** Running on macOS, where app shortcuts use ⌘ and Ctrl keys are left to the shell. */
export const IS_MAC = (typeof navigator !== "undefined" ? (navigator.platform ?? "") : "").toLowerCase().includes("mac");
