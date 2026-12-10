import { ArrowDownIcon, ArrowUpIcon, GitBranchIcon, PencilLineIcon, TerminalIcon } from "lucide-react";
import { useDocs, useSelection } from "@/entities/file";
import { useGit, useGitStatus, type Repo } from "@/entities/repo";
import { useSessions } from "@/entities/session";

const accent = (hue: number) => ({ "--repo": `oklch(0.78 0.13 ${hue})` }) as React.CSSProperties;

function Item({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <span className="flex items-center gap-1 whitespace-nowrap" title={title}>
      {children}
    </span>
  );
}

export function StatusBar({ repo, showFile }: { repo: Repo | null; showFile: boolean }) {
  const status = useGitStatus(repo?.path ?? null);
  const gitError = useGit((s) => (repo ? s.errors[repo.path] : undefined));
  const sessionCount = useSessions((s) => (repo ? s.sessions.filter((x) => x.repoId === repo.id).length : 0));
  const path = useSelection((s) => (repo ? s.byRoot[repo.path]?.path : undefined));
  const doc = useDocs((s) => (path ? s.docs[path] : undefined));
  const changes = status?.entries.length ?? 0;

  return (
    <footer
      style={repo ? accent(repo.hue) : undefined}
      className="flex h-6 shrink-0 items-center justify-between gap-4 border-t bg-panel px-3 text-[0.71875rem] text-muted-foreground"
    >
      <div className="flex min-w-0 items-center gap-3">
        {repo ? (
          <>
            <Item title={repo.path}>
              <span className="size-2 rounded-full bg-repo" />
              <span className="font-medium text-foreground">{repo.name}</span>
            </Item>
            {gitError ? (
              <Item title={gitError}>
                <span className="text-deleted">git unavailable</span>
              </Item>
            ) : status?.is_repo ? (
              <>
                <Item title={status.upstream ? `Tracking ${status.upstream}` : "No upstream branch"}>
                  <GitBranchIcon className="size-3.5" />
                  {status.branch ?? "detached HEAD"}
                </Item>
                {(status.ahead > 0 || status.behind > 0) && (
                  <Item title={`${status.ahead} to push, ${status.behind} to pull`}>
                    <ArrowUpIcon className="size-3" />
                    {status.ahead}
                    <ArrowDownIcon className="size-3" />
                    {status.behind}
                  </Item>
                )}
                <Item title="Changed files">
                  <PencilLineIcon className="size-3" />
                  {changes === 0 ? "clean" : `${changes} change${changes === 1 ? "" : "s"}`}
                </Item>
              </>
            ) : (
              status && <Item>not a git repository</Item>
            )}
          </>
        ) : (
          <span>No repo open</span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-3">
        {showFile && doc?.status === "ready" && (
          <>
            {doc.language && <Item>{doc.language}</Item>}
            <Item>
              Ln {doc.line}, Col {doc.column}
            </Item>
            <Item>{doc.eol}</Item>
            <Item title={doc.detected ? "Detected automatically" : "Chosen by you"}>
              <span className="font-mono">
                {doc.encoding}
                {doc.bom ? " with BOM" : ""}
              </span>
            </Item>
          </>
        )}
        {repo && (
          <Item title="Terminal sessions in this repo">
            <TerminalIcon className="size-3.5" />
            {sessionCount}
          </Item>
        )}
      </div>
    </footer>
  );
}
