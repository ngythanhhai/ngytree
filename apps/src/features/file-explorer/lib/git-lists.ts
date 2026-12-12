import type { Branch, UnavailableReason } from "@/entities/repo";
import { relativeTime } from "@/shared/lib";

/** Only web links open from a list: the text comes from GitHub, which anyone can write to. */
export const isWebUrl = (url: string): boolean => /^https:\/\//i.test(url);

/** A label's colour as a CSS value, or undefined when it is not six hex digits. */
export function labelColor(color: string): string | undefined {
  return /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : undefined;
}

/** What a pull request's review decision says, and in which tone; none when nobody was asked. */
export function reviewOf(review: string | null): { label: string; tone: "good" | "bad" | "wait" } | null {
  switch (review) {
    case "APPROVED":
      return { label: "Approved", tone: "good" };
    case "CHANGES_REQUESTED":
      return { label: "Changes requested", tone: "bad" };
    case "REVIEW_REQUIRED":
      return { label: "Review required", tone: "wait" };
    default:
      return null;
  }
}

/** How a branch stands against its upstream: `↑2 ↓1`, `gone` when the remote deleted it, `` when level or untracked. */
export function branchSync(branch: Pick<Branch, "ahead" | "behind" | "gone">): string {
  if (branch.gone) return "gone";
  return [branch.ahead > 0 ? `↑${branch.ahead}` : "", branch.behind > 0 ? `↓${branch.behind}` : ""].filter(Boolean).join(" ");
}

/** How long ago an ISO 8601 time was, as a short age; "" when the time is missing or not a time. */
export function ageOf(iso: string, now: number = Date.now()): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? relativeTime(ms, now) : "";
}

/** What to tell the user when a GitHub list is unavailable, and what to do about it. */
export function unavailableText(reason: UnavailableReason, message: string): { title: string; hint?: string } {
  switch (reason) {
    case "no_gh":
      return { title: "The GitHub CLI is not installed.", hint: "Install it from cli.github.com, then refresh." };
    case "not_signed_in":
      return { title: "Not signed in to GitHub.", hint: "Run gh auth login in a terminal, then refresh." };
    case "no_remote":
      return { title: "This repo has no GitHub remote." };
    default:
      return { title: message || "Could not read GitHub." };
  }
}
