/// <reference types="vite/client" />

// Monaco's ESM entry has no typings of its own; reuse the package's.
declare module "monaco-editor/esm/vs/editor/editor.main.js" {
  export * from "monaco-editor";
}
