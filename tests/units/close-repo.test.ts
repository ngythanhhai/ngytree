import { beforeEach, describe, expect, it, vi } from "vitest";

const { closeDocument, closeRepoSessions } = vi.hoisted(() => ({
  closeDocument: vi.fn(),
  closeRepoSessions: vi.fn(),
}));
vi.mock("@/features/editor", () => ({ closeDocument }));
vi.mock("@/entities/session", () => ({ closeRepoSessions }));

import { unsavedFilesOf, useDocs, useSelection } from "@/entities/file";
import { useRepos } from "@/entities/repo";
import { closeRepo } from "@/pages/workspace/model/close-repo";

const repo = { id: "/a", path: "/a", name: "a", hue: 1 };

beforeEach(() => {
  closeDocument.mockClear();
  closeRepoSessions.mockClear();
  useRepos.setState({ repos: [repo, { id: "/b", path: "/b", name: "b", hue: 2 }], activeId: "/a" });
  useSelection.setState({ byRoot: {} });
  useDocs.setState({ docs: {} });
});

describe("closeRepo", () => {
  it("ends the sessions and closes every open file of the repo, and only of that repo", () => {
    useSelection.getState().open("/a", "/a/x.ts");
    useSelection.getState().open("/b", "/b/y.ts");
    // A document whose tab is already gone still holds a model.
    useDocs.getState().patch("/a/leftover.ts", { root: "/a", dirty: true });
    useDocs.getState().patch("/b/y.ts", { root: "/b" });

    closeRepo(repo);

    expect(closeRepoSessions).toHaveBeenCalledWith("/a");
    expect(closeDocument.mock.calls.map((c) => c[0]).sort()).toEqual(["/a/leftover.ts", "/a/x.ts"]);
    expect(useSelection.getState().byRoot["/a"]).toBeUndefined();
    expect(useSelection.getState().byRoot["/b"]?.open).toEqual(["/b/y.ts"]);
    expect(useRepos.getState().repos.map((r) => r.id)).toEqual(["/b"]);
  });
});

describe("unsavedFilesOf", () => {
  it("warns about every unsaved file closing the repo would drop, nested repos included", () => {
    // /a/inner is open as its own repo too; the file's document was opened from there.
    useSelection.getState().open("/a", "/a/inner/x.ts");
    useDocs.getState().patch("/a/inner/x.ts", { root: "/a/inner", dirty: true });
    useDocs.getState().patch("/a/clean.ts", { root: "/a", dirty: false });
    useDocs.getState().patch("/a/leftover.ts", { root: "/a", dirty: true });
    expect(unsavedFilesOf("/a").sort()).toEqual(["/a/inner/x.ts", "/a/leftover.ts"]);
  });
});
