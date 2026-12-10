import { cn } from "@/shared/lib";
import type { ChatEntry, EntryKind, Provider } from "../model/types";

const AGENT: Record<Provider, string> = { claude: "Claude" };

export function entryLabel(entry: ChatEntry, provider: Provider): string {
  switch (entry.kind) {
    case "user":
      return "You";
    case "assistant":
      return AGENT[provider];
    case "shell":
      return "Shell";
    case "tool":
      return entry.tool ?? "Tool";
  }
}

/**
 * The mark on the timeline rail. You: a filled accent dot. The agent: a hollow
 * dot. Tools and shell commands: a small square, since they are actions, not words.
 */
export function EntryMark({ kind, className }: { kind: EntryKind; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "block shrink-0 ring-[3px] ring-panel",
        kind === "user" && "size-[7px] rounded-full bg-primary",
        kind === "assistant" && "size-[7px] rounded-full border border-muted-foreground bg-panel",
        kind === "tool" && "size-[5px] rounded-[1px] bg-dim",
        kind === "shell" && "size-[5px] rounded-[1px] bg-modified",
        className,
      )}
    />
  );
}
