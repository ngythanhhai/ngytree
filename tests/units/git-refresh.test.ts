import { beforeEach, describe, expect, it, vi } from "vitest";

const gitStatus = vi.fn();
vi.mock("@/entities/repo/api/git", () => ({ gitStatus: (root: string) => gitStatus(root) }));

import { refreshGit, useGit } from "@/entities/repo/model/git";

const status = (branch: string) => ({
  is_repo: true,
  branch,
  detached: false,
  upstream: null,
  ahead: 0,
  behind: 0,
  entries: [],
  staged_elsewhere: 0,
});

beforeEach(() => {
  gitStatus.mockReset();
  useGit.setState({ status: {}, errors: {} });
});

describe("refreshGit", () => {
  it("stores the status for the root", async () => {
    gitStatus.mockResolvedValue(status("main"));
    await refreshGit("/r");
    expect(useGit.getState().status["/r"]?.branch).toBe("main");
  });

  it("runs once more when asked during a run, so a save is never left with stale status", async () => {
    let finishFirst: (v: unknown) => void = () => {};
    gitStatus.mockImplementationOnce(() => new Promise((resolve) => (finishFirst = resolve)));
    gitStatus.mockResolvedValue(status("second"));

    const first = refreshGit("/r");
    void refreshGit("/r");
    void refreshGit("/r");
    finishFirst(status("first"));
    await first;
    await vi.waitFor(() => expect(useGit.getState().status["/r"]?.branch).toBe("second"));
    expect(gitStatus).toHaveBeenCalledTimes(2);
  });

  it("records the failure and treats the folder as not a repo", async () => {
    gitStatus.mockRejectedValue({ kind: "git", message: "git is not installed" });
    await refreshGit("/r");
    expect(useGit.getState().errors["/r"]).toBe("git is not installed");
    expect(useGit.getState().status["/r"]?.is_repo).toBe(false);
  });
});

describe("refreshGit failures", () => {
  it("keeps the last known status when a later poll fails", async () => {
    gitStatus.mockResolvedValueOnce(status("main"));
    await refreshGit("/r");
    gitStatus.mockRejectedValueOnce({ kind: "git", message: "index.lock exists" });
    await refreshGit("/r");
    expect(useGit.getState().status["/r"]?.branch).toBe("main");
    expect(useGit.getState().status["/r"]?.is_repo).toBe(true);
    expect(useGit.getState().errors["/r"]).toBe("index.lock exists");
  });

  it("clears the error once a poll succeeds again", async () => {
    gitStatus.mockRejectedValueOnce({ kind: "git", message: "boom" });
    await refreshGit("/r");
    gitStatus.mockResolvedValueOnce(status("main"));
    await refreshGit("/r");
    expect(useGit.getState().errors["/r"]).toBeUndefined();
    expect(useGit.getState().status["/r"]?.is_repo).toBe(true);
  });
});

describe("refreshGit polling", () => {
  it("keeps the same status object when nothing changed, so nothing re-renders", async () => {
    gitStatus.mockResolvedValue(status("main"));
    await refreshGit("/r");
    const before = useGit.getState().status["/r"];
    gitStatus.mockResolvedValue(status("main"));
    await refreshGit("/r");
    expect(useGit.getState().status["/r"]).toBe(before);
  });
});
