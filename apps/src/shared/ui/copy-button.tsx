import { useEffect, useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { copyText } from "@/shared/lib/clipboard";
import { toast } from "@/shared/lib/toast";
import { cn } from "@/shared/lib/utils";

/** An icon button that copies `text` and shows a check for a moment. */
export function CopyButton({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1200);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <button
      type="button"
      title={copied ? "Copied" : label}
      aria-label={copied ? "Copied" : label}
      onClick={(e) => {
        e.stopPropagation();
        void copyText(text).then((ok) => (ok ? setCopied(true) : toast.error("Could not copy to the clipboard")));
      }}
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60",
        copied && "text-added hover:text-added",
        className,
      )}
    >
      {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
    </button>
  );
}
