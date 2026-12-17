import { describe, expect, it } from "vite-plus/test";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import { WS_METHODS, WsRpcGroup } from "../rpc.ts";
import { VCS_COMMIT_GRAPH_MAX_LIMIT } from "./gitGraph.ts";

describe("Git Graph RPC", () => {
  it("registers the commit graph request with its payload and success schemas", () => {
    const commitGraph = WsRpcGroup.requests.get(WS_METHODS.vcsGetCommitGraph);
    if (commitGraph === undefined) throw new Error("vcs.getCommitGraph is not registered");
    const decodePayload = Schema.decodeUnknownExit(commitGraph.payloadSchema);
    const decodeSuccess = Schema.decodeUnknownExit(commitGraph.successSchema);

    expect(Exit.isSuccess(decodePayload({ cwd: "/repo", refName: "main", limit: 100 }))).toBe(true);
    expect(
      Exit.isSuccess(
        decodePayload({ cwd: "/repo", refName: "main", limit: VCS_COMMIT_GRAPH_MAX_LIMIT }),
      ),
    ).toBe(true);
    expect(
      Exit.isSuccess(decodePayload({ cwd: "/repo", refName: "main", limit: 100, cursor: 0 })),
    ).toBe(true);
    expect(
      Exit.isFailure(
        decodePayload({ cwd: "/repo", refName: "main", limit: VCS_COMMIT_GRAPH_MAX_LIMIT + 1 }),
      ),
    ).toBe(true);
    expect(Exit.isFailure(decodePayload({ cwd: "/repo", refName: "main", limit: 0 }))).toBe(true);
    expect(Exit.isFailure(decodePayload({ cwd: "/repo", refName: "  ", limit: 10 }))).toBe(true);
    expect(Exit.isSuccess(decodeSuccess({ commits: [], nextCursor: null, truncated: false }))).toBe(
      true,
    );
    expect(Exit.isFailure(decodeSuccess({ commits: [], nextCursor: null }))).toBe(true);
  });
});
