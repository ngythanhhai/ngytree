import { AsteriskIcon, BoxIcon, OrbitIcon, SquareTerminalIcon } from "lucide-react";
import { cn } from "@/shared/lib";
import type { SessionKind } from "../model/kinds";

const ICONS = {
  shell: { Icon: SquareTerminalIcon, tone: "text-muted-foreground" },
  claude: { Icon: AsteriskIcon, tone: "text-modified" },
  codex: { Icon: BoxIcon, tone: "text-foreground" },
  agy: { Icon: OrbitIcon, tone: "text-renamed" },
} as const;

/** A generic mark per session kind; tool names say which agent, no brand logos. */
export function SessionIcon({ kind, className }: { kind: SessionKind | undefined; className?: string }) {
  const { Icon, tone } = ICONS[kind ?? "shell"] ?? ICONS.shell;
  return <Icon aria-hidden className={cn("size-3.5 shrink-0", tone, className)} />;
}
