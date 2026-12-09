import { useEffect } from "react";
import { initSessionEvents } from "@/entities/session";
import { WorkspacePage } from "@/pages/workspace";
import { Toaster } from "@/shared/ui";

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
