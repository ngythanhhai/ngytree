import { XIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { useToasts } from "@/shared/lib/toast";

export function Toaster() {
  const items = useToasts((s) => s.items);
  const dismiss = useToasts((s) => s.dismiss);
  return (
    <div
      className="pointer-events-none fixed right-3 bottom-9 z-[100] flex w-80 flex-col gap-2"
      role="status"
      aria-live="polite"
    >
      {items.map((t) => (
        <div
          key={t.id}
          className={cn(
            "pointer-events-auto flex items-start gap-2 rounded-lg border bg-popover px-3 py-2 text-[0.78125rem] shadow-lg select-text animate-in fade-in-0 slide-in-from-bottom-2",
            t.kind === "error" ? "border-destructive/50" : "border-border",
          )}
        >
          <span className={cn("mt-1 size-1.5 shrink-0 rounded-full", t.kind === "error" ? "bg-destructive" : "bg-primary")} />
          <p className="min-w-0 flex-1 break-words">{t.text}</p>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => dismiss(t.id)}
            className="text-muted-foreground hover:text-foreground"
          >
            <XIcon className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
