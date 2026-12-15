import { assert, describe, it } from "@effect/vitest";

import { attachCommitRefs, parseCommitGraphLog, parseCommitRefLines } from "./commitGraph.ts";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);

const record = (sha: string, parents: string, subject: string, body = "") =>
  [sha, parents, subject, body, "Ada", "ada@example.test", "2026-01-02T03:04:05+00:00"].join("\0");
const refLine = (sha: string, ref: string) => `${sha}\0${ref}\n`;

describe("parseCommitGraphLog", () => {
  it("reads one commit from seven fields", () => {
    const stdout = record(A, `${B} ${C}`, "merge side", "body line 1\nbody line 2\n");
    assert.deepEqual(parseCommitGraphLog(stdout, false), {
      commits: [
        {
          sha: A,
          parents: [B, C],
          subject: "merge side",
          body: "body line 1\nbody line 2\n",
          authorName: "Ada",
          authorEmail: "ada@example.test",
          committedAt: "2026-01-02T03:04:05+00:00",
        },
      ],
      malformed: false,
    });
  });

  it("reads a root commit as having no parents and an empty body", () => {
    const parsed = parseCommitGraphLog(record(A, "", "init"), false);
    assert.deepEqual(parsed.commits[0]?.parents, []);
    assert.equal(parsed.commits[0]?.body, "");
  });

  it("keeps only complete records from truncated output", () => {
    const first = record(A, B, "one");
    const second = record(B, "", "two");
    assert.deepEqual(
      parseCommitGraphLog(`${first}\0${second.slice(0, 30)}`, true).commits.map((c) => c.sha),
      [A],
    );
    assert.deepEqual(
      parseCommitGraphLog(`${first}\0${second.slice(0, second.length - 10)}`, true).commits.map(
        (c) => c.sha,
      ),
      [A],
    );
  });

  it("reports untruncated output with a partial record as malformed", () => {
    const first = record(A, B, "one");
    const second = record(B, "", "two");
    assert.equal(parseCommitGraphLog(`${first}\0${second.slice(0, 30)}`, false).malformed, true);
    assert.equal(
      parseCommitGraphLog(`${first}\0${second.slice(0, second.length - 10)}`, false).malformed,
      true,
    );
  });

  it("reports a record whose sha or parent is not an object id as malformed", () => {
    assert.equal(parseCommitGraphLog(record("abc123", "", "init"), false).malformed, true);
    assert.equal(parseCommitGraphLog(record(A, "HEAD~1", "init"), false).malformed, true);
  });

  it("reads empty output as no commits", () => {
    assert.deepEqual(parseCommitGraphLog("", false), { commits: [], malformed: false });
  });
});

describe("parseCommitRefLines", () => {
  it("sorts refs into local, remote and tag by namespace", () => {
    const stdout =
      refLine(A, "refs/heads/main") +
      refLine(A, "refs/remotes/origin/main") +
      refLine(A, "refs/tags/v1.0.0");
    const parsed = parseCommitRefLines(stdout, false);
    assert.equal(parsed.malformed, false);
    assert.deepEqual(parsed.bySha.get(A), [
      { kind: "local", name: "main" },
      { kind: "remote", name: "origin/main" },
      { kind: "tag", name: "v1.0.0" },
    ]);
  });

  it("drops remote symbolic refs and other namespaces", () => {
    const stdout =
      refLine(A, "refs/remotes/origin/HEAD") +
      refLine(A, "refs/mirror/origin/mirrored") +
      refLine(A, "refs/heads/main");
    assert.deepEqual(parseCommitRefLines(stdout, false).bySha.get(A), [
      { kind: "local", name: "main" },
    ]);
  });

  it("drops an unterminated last line from truncated output", () => {
    const parsed = parseCommitRefLines(
      `${refLine(A, "refs/heads/main")}${B}\0refs/heads/fea`,
      true,
    );
    assert.deepEqual([...parsed.bySha.keys()], [A]);
    assert.equal(parsed.malformed, false);
  });

  it("reports a line without a separator as malformed", () => {
    assert.equal(parseCommitRefLines("refs/heads/main\n", false).malformed, true);
  });

  it("reads empty output as no refs", () => {
    assert.equal(parseCommitRefLines("", false).bySha.size, 0);
  });
});

describe("attachCommitRefs", () => {
  it("gives each commit the refs that point at it", () => {
    const commits = [
      { ...parseCommitGraphLog(record(A, B, "one"), false).commits[0]! },
      { ...parseCommitGraphLog(record(B, "", "two"), false).commits[0]! },
    ];
    const attached = attachCommitRefs(
      commits,
      parseCommitRefLines(refLine(A, "refs/heads/main"), false),
    );
    assert.deepEqual(
      attached.map((commit) => commit.refs),
      [[{ kind: "local", name: "main" }], []],
    );
  });
});
