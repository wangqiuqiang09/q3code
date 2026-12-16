import { describe, expect, it } from "vite-plus/test";
import { EnvironmentId } from "@t3tools/contracts";

import { vcsRefTargetKey } from "./vcsRef.ts";

const environmentId = EnvironmentId.make("env-1");
const base = { environmentId, cwd: "/repo", query: "feature" };

describe("vcsRefTargetKey", () => {
  it("keys an absent ref kind distinctly from every explicit kind", () => {
    const keys = [
      vcsRefTargetKey(base),
      vcsRefTargetKey({ ...base, refKind: "all" }),
      vcsRefTargetKey({ ...base, refKind: "local" }),
      vcsRefTargetKey({ ...base, refKind: "remote" }),
    ];
    expect(keys).not.toContain(null);
    expect(new Set(keys).size).toBe(4);
  });

  it("returns the same key for the same inputs", () => {
    expect(vcsRefTargetKey(base)).toBe(vcsRefTargetKey({ ...base }));
    expect(vcsRefTargetKey({ ...base, refKind: "local" })).toBe(
      vcsRefTargetKey({ ...base, refKind: "local" }),
    );
  });

  it("has no key while the environment or checkout is missing", () => {
    expect(vcsRefTargetKey({ ...base, environmentId: null })).toBeNull();
    expect(vcsRefTargetKey({ ...base, cwd: null })).toBeNull();
  });
});
