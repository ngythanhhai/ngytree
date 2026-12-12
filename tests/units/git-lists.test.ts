import { describe, expect, it } from "vitest";
import { ageOf, branchSync, isWebUrl, labelColor, reviewOf, unavailableText } from "@/features/file-explorer/lib/git-lists";

describe("isWebUrl", () => {
  it("lets only https links open", () => {
    expect(isWebUrl("https://github.com/o/r/pull/1")).toBe(true);
    expect(isWebUrl("http://example.com")).toBe(false);
    expect(isWebUrl("file:///etc/passwd")).toBe(false);
    expect(isWebUrl("javascript:alert(1)")).toBe(false);
    expect(isWebUrl("")).toBe(false);
  });
});

describe("labelColor", () => {
  it("accepts six hex digits and nothing a style could be injected through", () => {
    expect(labelColor("d73a4a")).toBe("#d73a4a");
    expect(labelColor("D73A4A")).toBe("#D73A4A");
    expect(labelColor("red")).toBeUndefined();
    expect(labelColor("fff")).toBeUndefined();
    expect(labelColor("000000; background: url(x)")).toBeUndefined();
    expect(labelColor("")).toBeUndefined();
  });
});

describe("reviewOf", () => {
  it("names the review decision and its tone", () => {
    expect(reviewOf("APPROVED")).toEqual({ label: "Approved", tone: "good" });
    expect(reviewOf("CHANGES_REQUESTED")).toEqual({ label: "Changes requested", tone: "bad" });
    expect(reviewOf("REVIEW_REQUIRED")).toEqual({ label: "Review required", tone: "wait" });
  });

  it("says nothing when nobody was asked or the value is unknown", () => {
    expect(reviewOf(null)).toBeNull();
    expect(reviewOf("SOMETHING_NEW")).toBeNull();
  });
});

describe("branchSync", () => {
  it("shows how far ahead and behind a branch is", () => {
    expect(branchSync({ ahead: 2, behind: 1, gone: false })).toBe("↑2 ↓1");
    expect(branchSync({ ahead: 3, behind: 0, gone: false })).toBe("↑3");
    expect(branchSync({ ahead: 0, behind: 4, gone: false })).toBe("↓4");
  });

  it("is empty when level, and says gone when the remote branch was deleted", () => {
    expect(branchSync({ ahead: 0, behind: 0, gone: false })).toBe("");
    expect(branchSync({ ahead: 1, behind: 0, gone: true })).toBe("gone");
  });
});

describe("ageOf", () => {
  it("shows how long ago a time was", () => {
    const now = Date.parse("2026-01-02T00:00:00Z");
    expect(ageOf("2026-01-01T23:00:00Z", now)).toBe("1h");
    expect(ageOf("2026-01-01T23:59:59Z", now)).toBe("now");
  });

  it("is empty for a time that is missing or not a time", () => {
    expect(ageOf("")).toBe("");
    expect(ageOf("x")).toBe("");
  });
});

describe("unavailableText", () => {
  it("tells what to do when the GitHub CLI is missing or not signed in", () => {
    expect(unavailableText("no_gh", "").hint).toMatch(/cli\.github\.com/);
    expect(unavailableText("not_signed_in", "").hint).toMatch(/gh auth login/);
    expect(unavailableText("no_remote", "").hint).toBeUndefined();
  });

  it("passes the CLI's own words through for anything else", () => {
    expect(unavailableText("failed", "HTTP 502").title).toBe("HTTP 502");
    expect(unavailableText("failed", "").title).not.toBe("");
  });
});
