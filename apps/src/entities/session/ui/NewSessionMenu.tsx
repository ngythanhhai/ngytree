import { Fragment, type ReactElement } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "@/shared/ui";
import { SESSION_KINDS, type SessionKind } from "../model/kinds";
import { startSession } from "../model/actions";
import { SessionIcon } from "./SessionIcon";

/**
 * The "+" menu: a plain terminal, or a coding agent started in one, in the repo
 * folder. `trigger` is the button that opens it.
 */
export function NewSessionMenu({
  repo,
  trigger,
  align = "start",
  onStarted,
}: {
  repo: { id: string; path: string };
  trigger: ReactElement;
  align?: "start" | "end";
  onStarted?: (id: number) => void;
}) {
  const start = (kind: SessionKind) =>
    void startSession(repo.id, repo.path, kind).then((id) => {
      if (id !== null) onStarted?.(id);
    });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent align={align}>
        {SESSION_KINDS.map(({ kind, label }, i) => (
          <Fragment key={kind}>
            {i === 1 && <DropdownMenuSeparator />}
            <DropdownMenuItem onClick={() => start(kind)}>
              <SessionIcon kind={kind} />
              {label}
              {kind === "shell" && <DropdownMenuShortcut>⌘T</DropdownMenuShortcut>}
            </DropdownMenuItem>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
