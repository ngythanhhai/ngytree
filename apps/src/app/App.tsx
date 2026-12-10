import { useEffect } from "react";
import { initSessionEvents } from "@/entities/session";
import { WorkspacePage } from "@/pages/workspace";
import { applyAppearance, useAppearance } from "@/shared/config";
import { Toaster } from "@/shared/ui";

// Before the first render, so the saved fonts and background show from the start.
applyAppearance(useAppearance.getState());
useAppearance.subscribe((state) => applyAppearance(state));

export function App() {
  useEffect(() => {
    void initSessionEvents();
  }, []);
  return (
    <>
      <WorkspacePage />
      <Toaster />
    </>
  );
}
