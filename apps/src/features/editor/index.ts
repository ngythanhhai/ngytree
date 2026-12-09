import { lazy } from "react";

/** Monaco is large, so the editor loads the first time the File tab is shown. */
export const FileTab = lazy(() => import("./ui/FileTab"));
