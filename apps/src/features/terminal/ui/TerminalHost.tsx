import { PlusIcon, TerminalSquareIcon } from "lucide-react";
import { NewSessionMenu, useSessions } from "@/entities/session";
import type { Repo } from "@/entities/repo";
import { Button } from "@/shared/ui/button";
import { TerminalView } from "./TerminalView";

/**
 * Keeps one terminal view per session, across all repos, and shows only the
 * active repo's active session. Hidden ones stay mounted so output keeps flowing.
 */
export function TerminalHost({ repo, visible }: { repo: Repo | null; visible: boolean }) {
  const sessions = useSessions((s) => s.sessions);
  const activeId = useSessions((s) => (repo ? s.activeByRepo[repo.id] : undefined));
  const hasActive = sessions.some((s) => s.id === activeId);

  return (
    <div className="absolute inset-0 bg-background">
      {sessions.map((s) => (
        <TerminalView
          key={s.id}
          id={s.id}
          shown={visible && repo?.id === s.repoId && s.id === activeId}
        />
      ))}
      {repo && !hasActive && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-muted-foreground">
          <TerminalSquareIcon className="size-8 text-dim" />
          <p>No terminal in {repo.name}</p>
          <NewSessionMenu
            repo={repo}
            trigger={
              <Button size="sm">
                <PlusIcon /> New terminal
              </Button>
            }
          />
        </div>
      )}
    </div>
  );
}
