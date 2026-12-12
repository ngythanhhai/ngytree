import { useEffect, useState } from "react";
import { CheckIcon, ChevronRightIcon, CircleDotIcon, GitBranchIcon, GitPullRequestDraftIcon, GitPullRequestIcon } from "lucide-react";
import {
  loadList,
  useRepoLists,
  type Branch,
  type GitStatus,
  type Issue,
  type Listing,
  type PullRequest,
  type Repo,
  type Slot,
} from "@/entities/repo";
import { errorMessage, openUrl } from "@/shared/api";
import { cn, relativeTime, toast } from "@/shared/lib";
import { Collapse } from "@/shared/ui/collapse";
import { ageOf, branchSync, isWebUrl, labelColor, reviewOf, unavailableText } from "../lib/git-lists";

const note = "px-2 py-1.5 text-[0.75rem] leading-snug text-dim";

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section aria-label={title} className="mt-1.5 first:mt-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-6 w-full items-center gap-1 rounded-sm pr-2 pl-1.5 text-left outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        <ChevronRightIcon className={cn("size-3.5 shrink-0 text-dim transition-transform", open && "rotate-90")} />
        <h3 className="flex-1 text-[0.6875rem] font-medium tracking-wide text-dim uppercase">{title}</h3>
        {count !== undefined && <span className="font-mono text-[0.6875rem] text-dim tabular-nums">{count}</span>}
      </button>
      <Collapse open={open}>{children}</Collapse>
    </section>
  );
}

function openLink(url: string) {
  if (!isWebUrl(url)) return;
  openUrl(url).catch((e) => toast.error(`Could not open the link: ${errorMessage(e)}`));
}

/** The body of a list: what it holds, or why it holds nothing. */
function Body<T>({
  slot,
  listing,
  empty,
  render,
}: {
  slot: Slot<unknown> | undefined;
  /** The items, or why there are none; undefined before the first answer. */
  listing: { items: T[] } | { unavailable: { title: string; hint?: string } } | undefined;
  empty: string;
  render: (items: T[]) => React.ReactNode;
}) {
  // A failed reload keeps the last list on screen, so it says so above it.
  const failed = slot?.error ? <p className={cn(note, "text-destructive")}>Could not refresh: {slot.error}</p> : null;
  if (!listing) return failed ?? <p className={note}>Loading…</p>;
  if ("unavailable" in listing) {
    const { title, hint } = listing.unavailable;
    return (
      <div className={note}>
        {failed}
        <p>{title}</p>
        {hint && <p className="mt-0.5">{hint}</p>}
      </div>
    );
  }
  return (
    <>
      {failed}
      {listing.items.length === 0 ? <p className={note}>{empty}</p> : <ul>{render(listing.items)}</ul>}
    </>
  );
}

/** `Listing` from the backend, as what `Body` takes. */
function readListing<T>(listing: Listing<T> | undefined): { items: T[] } | { unavailable: { title: string; hint?: string } } | undefined {
  if (!listing) return undefined;
  if (listing.state === "ready") return { items: listing.items };
  return { unavailable: unavailableText(listing.reason, listing.message) };
}

function BranchRow({ branch }: { branch: Branch }) {
  const sync = branchSync(branch);
  return (
    <li
      title={[branch.name, branch.upstream && `tracks ${branch.upstream}`, branch.subject].filter(Boolean).join("\n")}
      className="flex h-6 items-center gap-2 rounded-sm px-2 text-[0.78125rem]"
    >
      {branch.current ? <CheckIcon className="size-3.5 shrink-0 text-repo" /> : <GitBranchIcon className="size-3.5 shrink-0 text-dim" />}
      <span className={cn("min-w-0 flex-1 truncate", branch.current ? "font-medium text-foreground" : "text-foreground/85")}>{branch.name}</span>
      {sync && <span className={cn("shrink-0 font-mono text-[0.6875rem]", branch.gone ? "text-modified" : "text-muted-foreground")}>{sync}</span>}
      {branch.committed > 0 && <span className="w-9 shrink-0 text-right text-[0.6875rem] text-dim">{relativeTime(branch.committed * 1000)}</span>}
    </li>
  );
}

function Row({
  url,
  icon,
  title,
  tooltip,
  children,
}: {
  url: string;
  icon: React.ReactNode;
  title: string;
  tooltip: string;
  children: React.ReactNode;
}) {
  return (
    <li>
      <button
        type="button"
        title={tooltip}
        disabled={!isWebUrl(url)}
        onClick={() => openLink(url)}
        className="flex w-full min-w-0 items-start gap-2 rounded-sm px-2 py-1 text-left outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        <span className="mt-0.5 shrink-0">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.78125rem] text-foreground/90">{title}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-[0.6875rem] text-dim">{children}</span>
        </span>
      </button>
    </li>
  );
}

const TONES = { good: "text-added", bad: "text-deleted", wait: "text-modified" } as const;

function PullRow({ pr }: { pr: PullRequest }) {
  const review = reviewOf(pr.review);
  return (
    <Row
      url={pr.url}
      title={pr.title}
      tooltip={`#${pr.number} ${pr.title}\n${pr.branch} by ${pr.author || "unknown"}`}
      icon={
        pr.draft ? <GitPullRequestDraftIcon className="size-3.5 text-dim" /> : <GitPullRequestIcon className="size-3.5 text-added" />
      }
    >
      <span className="shrink-0 font-mono">#{pr.number}</span>
      <span className="min-w-0 flex-1 truncate">{pr.branch}</span>
      {pr.draft && <span className="shrink-0">Draft</span>}
      {review && <span className={cn("shrink-0", TONES[review.tone])}>{review.label}</span>}
      <span className="shrink-0">{ageOf(pr.updated_at)}</span>
    </Row>
  );
}

function IssueRow({ issue }: { issue: Issue }) {
  return (
    <Row
      url={issue.url}
      title={issue.title}
      tooltip={`#${issue.number} ${issue.title}\nby ${issue.author || "unknown"}`}
      icon={<CircleDotIcon className="size-3.5 text-added" />}
    >
      <span className="shrink-0 font-mono">#{issue.number}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
        {issue.labels.map((label) => (
          <span key={label.name} className="flex min-w-0 shrink items-center gap-1" title={label.name}>
            <span className="size-1.5 shrink-0 rounded-full bg-dim" style={{ backgroundColor: labelColor(label.color) }} />
            <span className="truncate">{label.name}</span>
          </span>
        ))}
      </span>
      <span className="shrink-0">{ageOf(issue.updated_at)}</span>
    </Row>
  );
}

/**
 * The Git view: local branches, and the open pull requests and issues of the repo's GitHub project
 * (read through the GitHub CLI). Lists only: a click on a pull request or issue opens it in the browser.
 */
export function GitPanel({ repo, status, active }: { repo: Repo; status: GitStatus | undefined; active: boolean }) {
  const root = repo.path;
  const lists = useRepoLists(root);

  // Branches are local and cheap: read them again when the view opens and when the current one, or how
  // far it is ahead or behind, changes (a commit, a pull, a checkout in a terminal).
  const sync = status ? `${status.branch}:${status.ahead}:${status.behind}` : "";
  useEffect(() => {
    if (active && status?.is_repo) void loadList(root, "branches", true);
  }, [active, root, sync, status?.is_repo]);
  // GitHub is a network call: opening the view loads it unless it was read a minute ago. Refresh forces it.
  useEffect(() => {
    if (!active || !status?.is_repo) return;
    void loadList(root, "pulls");
    void loadList(root, "issues");
  }, [active, root, status?.is_repo]);

  if (!status) return <p className="px-3 py-6 text-center text-[0.78125rem] text-dim">Reading git status…</p>;
  if (!status.is_repo) return <p className="px-3 py-6 text-center text-[0.78125rem] text-dim">This folder is not a git repository.</p>;

  const branches = lists?.branches.data;
  const pulls = readListing(lists?.pulls.data);
  const issues = readListing(lists?.issues.data);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
      <Section title="Branches" count={branches?.length}>
        <Body
          slot={lists?.branches}
          listing={branches ? { items: branches } : undefined}
          empty="No branches yet."
          render={(items) => items.map((b) => <BranchRow key={b.name} branch={b} />)}
        />
      </Section>
      <Section title="Pull requests" count={pulls && "items" in pulls ? pulls.items.length : undefined}>
        <Body slot={lists?.pulls} listing={pulls} empty="No open pull requests." render={(items) => items.map((p) => <PullRow key={p.number} pr={p} />)} />
      </Section>
      <Section title="Issues" count={issues && "items" in issues ? issues.items.length : undefined}>
        <Body slot={lists?.issues} listing={issues} empty="No open issues." render={(items) => items.map((i) => <IssueRow key={i.number} issue={i} />)} />
      </Section>
    </div>
  );
}

