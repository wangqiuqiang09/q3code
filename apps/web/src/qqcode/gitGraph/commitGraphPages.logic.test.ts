import { describe, expect, it } from "vite-plus/test";
import { EnvironmentId } from "@t3tools/contracts";

import { commitGraphTargetKey, mergeCommitGraphPages } from "./commitGraphPages.logic";

const environmentId = EnvironmentId.make("env-1");
const commit = (sha: string) => ({
  sha,
  parents: [],
  subject: sha,
  body: "",
  authorName: "t",
  authorEmail: "t@t",
  committedAt: "2026-01-02T03:04:05+00:00",
  refs: [],
});
const page = (shas: string[], nextCursor: number | null, truncated = false) => ({
  commits: shas.map(commit),
  nextCursor,
  truncated,
});

describe("commitGraphTargetKey", () => {
  it("keys a complete target by environment, checkout and ref", () => {
    expect(commitGraphTargetKey({ environmentId, cwd: "/repo", refName: "main" })).toBe(
      JSON.stringify([environmentId, "/repo", "main"]),
    );
  });

  it("has no key while a part is missing", () => {
    expect(commitGraphTargetKey({ environmentId: null, cwd: "/repo", refName: "main" })).toBeNull();
    expect(commitGraphTargetKey({ environmentId, cwd: null, refName: "main" })).toBeNull();
    expect(commitGraphTargetKey({ environmentId, cwd: "/repo", refName: null })).toBeNull();
  });
});

describe("mergeCommitGraphPages", () => {
  it("joins pages in order and takes the last cursor", () => {
    const merged = mergeCommitGraphPages([page(["a", "b"], 2), page(["c"], null)]);
    expect(merged.commits.map((c) => c.sha)).toEqual(["a", "b", "c"]);
    expect(merged.nextCursor).toBeNull();
    expect(merged.truncated).toBe(false);
  });

  it("keeps the first copy of a commit that two pages both contain", () => {
    const merged = mergeCommitGraphPages([page(["a", "b"], 2), page(["b", "c"], null)]);
    expect(merged.commits.map((c) => c.sha)).toEqual(["a", "b", "c"]);
  });

  it("reports truncation when any page was truncated", () => {
    expect(mergeCommitGraphPages([page(["a"], 1, true), page(["b"], null)]).truncated).toBe(true);
  });

  it("returns an empty graph for no pages", () => {
    expect(mergeCommitGraphPages([])).toEqual({ commits: [], nextCursor: null, truncated: false });
  });
});
