import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as FileSystem from "effect/FileSystem";

import { GitCommandError, type VcsGetCommitGraphResult } from "@t3tools/contracts";
import * as ServerConfig from "../config.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import { COMMIT_GRAPH_MAX_OUTPUT_BYTES } from "./commitGraph.ts";
import * as GitWorkflowService from "./GitWorkflowService.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsDriverRegistry from "../vcs/VcsDriverRegistry.ts";

const gitWorkflowTestLayer = GitWorkflowService.layerGitOnly.pipe(
  Layer.provide(VcsDriverRegistry.layer),
  Layer.provideMerge(GitVcsDriver.layer),
  Layer.provideMerge(VcsProcess.layer),
  Layer.provideMerge(
    ServerConfig.layerTest(process.cwd(), { prefix: "t3-git-workflow-" }).pipe(
      Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
    ),
  ),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

type GitDriver = GitVcsDriver.GitVcsDriver["Service"];

const IDENTITY = ["-c", "user.email=t@t", "-c", "user.name=t"];

const commitDate = (dayOffset: number) =>
  `2026-01-${String(2 + dayOffset).padStart(2, "0")}T03:04:05+00:00`;

const runGit = (driver: GitDriver, cwd: string, args: ReadonlyArray<string>, date?: string) =>
  driver.execute({
    operation: "test.setupRepo",
    cwd,
    args,
    ...(date === undefined ? {} : { env: { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }),
  });

const initRepository = (driver: GitDriver, cwd: string) =>
  runGit(driver, cwd, ["init", "-b", "main"]);

const commit = (driver: GitDriver, cwd: string, subject: string, date: string) =>
  runGit(driver, cwd, [...IDENTITY, "commit", "--allow-empty", "-m", subject], date);

const headSha = (driver: GitDriver, cwd: string) =>
  runGit(driver, cwd, ["rev-parse", "HEAD"]).pipe(Effect.map((result) => result.stdout.trim()));

const branchAt = (driver: GitDriver, cwd: string, name: string, sha: string) =>
  runGit(driver, cwd, ["branch", name, sha]);

const switchTo = (driver: GitDriver, cwd: string, name: string) =>
  runGit(driver, cwd, ["switch", name]);

/** Commits `s1`…`sN` so that `s1` is the newest, and returns their shas newest first. */
const linearShas = (driver: GitDriver, cwd: string, count: number) =>
  Effect.gen(function* () {
    yield* initRepository(driver, cwd);
    const shas: Array<string> = [];
    for (let index = count; index >= 1; index--) {
      yield* commit(driver, cwd, `s${index}`, commitDate(count - index));
      shas.unshift(yield* headSha(driver, cwd));
    }
    return shas;
  });

const commitBySha = (graph: VcsGetCommitGraphResult, sha: string) => {
  const match = graph.commits.find((candidate) => candidate.sha === sha);
  assert.isDefined(match);
  return match;
};

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))("GitWorkflowService", (it) => {
  it.effect("finds a name among the refs of every namespace", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-ref-named-" });
      const workflow = yield* GitWorkflowService.GitWorkflowService;
      const driver = yield* GitVcsDriver.GitVcsDriver;
      for (const args of [
        ["init", "-b", "main"],
        ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "--allow-empty", "-m", "init"],
        ["update-ref", "refs/remotes/upstream/feature/topic", "HEAD"],
        ["symbolic-ref", "refs/remotes/origin/alias", "refs/heads/main"],
        ["update-ref", "refs/mirror/origin/mirrored", "HEAD"],
      ]) {
        yield* driver.execute({ operation: "test.setupRepo", cwd, args });
      }
      const found = yield* Effect.forEach(
        ["main", "feature/topic", "alias", "mirrored", "t3/renamed", "feature/*"],
        (refName) => workflow.hasRefNamed({ cwd, refName }),
      );
      assert.deepEqual(found, [true, true, true, true, false, false]);
    }).pipe(Effect.scoped, Effect.provide(gitWorkflowTestLayer)),
  );

  it.effect("returns commits newest first with parents, refs and author", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const workflow = yield* GitWorkflowService.GitWorkflowService;
      const driver = yield* GitVcsDriver.GitVcsDriver;

      yield* initRepository(driver, cwd);
      yield* commit(driver, cwd, "A", commitDate(0));
      const A = yield* headSha(driver, cwd);
      yield* commit(driver, cwd, "B", commitDate(1));
      const B = yield* headSha(driver, cwd);
      yield* branchAt(driver, cwd, "feature", A);
      yield* switchTo(driver, cwd, "feature");
      yield* commit(driver, cwd, "C", commitDate(2));
      const C = yield* headSha(driver, cwd);
      yield* switchTo(driver, cwd, "main");
      const mergeDate = commitDate(3);
      yield* runGit(
        driver,
        cwd,
        [...IDENTITY, "merge", "--no-ff", "feature", "-m", "merge feature"],
        mergeDate,
      );
      const M = yield* headSha(driver, cwd);
      yield* runGit(driver, cwd, [...IDENTITY, "tag", "-a", "v1", "-m", "v1", A], commitDate(4));
      yield* runGit(driver, cwd, ["update-ref", "refs/remotes/origin/main", M]);

      const graph = yield* workflow.getCommitGraph({ cwd, refName: "main", limit: 10 });

      assert.equal(graph.commits[0]?.sha, M);
      assert.deepEqual(
        graph.commits
          .slice(1)
          .map((entry) => entry.sha)
          .sort(),
        [A, B, C].sort(),
      );
      assert.isBelow(
        graph.commits.findIndex((entry) => entry.sha === B),
        graph.commits.findIndex((entry) => entry.sha === A),
      );
      assert.deepEqual(commitBySha(graph, M).parents, [B, C]);
      assert.deepEqual(commitBySha(graph, B).parents, [A]);
      assert.deepEqual(commitBySha(graph, A).parents, []);
      assert.deepEqual(commitBySha(graph, M).refs, [
        { kind: "local", name: "main" },
        { kind: "remote", name: "origin/main" },
      ]);
      assert.deepEqual(commitBySha(graph, A).refs, [{ kind: "tag", name: "v1" }]);
      assert.equal(commitBySha(graph, M).subject, "merge feature");
      assert.equal(commitBySha(graph, M).authorName, "t");
      assert.equal(commitBySha(graph, M).committedAt, mergeDate);
      assert.isNull(graph.nextCursor);
      assert.isFalse(graph.truncated);
    }).pipe(Effect.scoped, Effect.provide(gitWorkflowTestLayer)),
  );

  it.effect("pages with a cursor and stops at the end", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const workflow = yield* GitWorkflowService.GitWorkflowService;
      const driver = yield* GitVcsDriver.GitVcsDriver;
      const [s1, s2, s3, s4, s5] = yield* linearShas(driver, cwd, 5);

      const first = yield* workflow.getCommitGraph({ cwd, refName: "main", limit: 2 });
      assert.deepEqual(
        first.commits.map((entry) => entry.sha),
        [s1, s2],
      );
      assert.equal(first.nextCursor, 2);

      const second = yield* workflow.getCommitGraph({
        cwd,
        refName: "main",
        limit: 2,
        cursor: 2,
      });
      assert.deepEqual(
        second.commits.map((entry) => entry.sha),
        [s3, s4],
      );
      assert.equal(second.nextCursor, 4);

      const last = yield* workflow.getCommitGraph({
        cwd,
        refName: "main",
        limit: 2,
        cursor: 4,
      });
      assert.deepEqual(
        last.commits.map((entry) => entry.sha),
        [s5],
      );
      assert.isNull(last.nextCursor);
    }).pipe(Effect.scoped, Effect.provide(gitWorkflowTestLayer)),
  );

  it.effect("reports exactly limit commits as the last page", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const workflow = yield* GitWorkflowService.GitWorkflowService;
      const driver = yield* GitVcsDriver.GitVcsDriver;
      const [s1, s2, s3, s4] = yield* linearShas(driver, cwd, 4);

      const first = yield* workflow.getCommitGraph({ cwd, refName: "main", limit: 2 });
      assert.deepEqual(
        first.commits.map((entry) => entry.sha),
        [s1, s2],
      );
      assert.equal(first.nextCursor, 2);

      const second = yield* workflow.getCommitGraph({
        cwd,
        refName: "main",
        limit: 2,
        cursor: 2,
      });
      assert.deepEqual(
        second.commits.map((entry) => entry.sha),
        [s3, s4],
      );
      assert.isNull(second.nextCursor);
    }).pipe(Effect.scoped, Effect.provide(gitWorkflowTestLayer)),
  );

  it.effect("returns complete commits when git output is cut short", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const workflow = yield* GitWorkflowService.GitWorkflowService;
      const driver = yield* GitVcsDriver.GitVcsDriver;
      yield* initRepository(driver, cwd);
      // The older commit's body alone passes the output cap, so the read ends inside its record.
      yield* driver.execute({
        operation: "test.setupRepo",
        cwd,
        args: [...IDENTITY, "commit", "--allow-empty", "-F", "-"],
        stdin: `big\n\n${"x".repeat(COMMIT_GRAPH_MAX_OUTPUT_BYTES + 1024)}`,
        env: { GIT_AUTHOR_DATE: commitDate(0), GIT_COMMITTER_DATE: commitDate(0) },
      });
      yield* commit(driver, cwd, "small", commitDate(1));
      const small = yield* headSha(driver, cwd);

      const graph = yield* workflow.getCommitGraph({ cwd, refName: "main", limit: 10 });

      assert.isTrue(graph.truncated);
      assert.deepEqual(
        graph.commits.map((entry) => entry.sha),
        [small],
      );
      const newest = commitBySha(graph, small);
      assert.match(newest.sha, /^[0-9a-f]{40}$/);
      assert.equal(newest.subject, "small");
      assert.equal(newest.body, "");
      assert.equal(newest.committedAt, commitDate(1));
    }).pipe(Effect.scoped, Effect.provide(gitWorkflowTestLayer)),
  );

  it.effect("refuses a ref name shaped like an option", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const workflow = yield* GitWorkflowService.GitWorkflowService;
      const driver = yield* GitVcsDriver.GitVcsDriver;
      yield* initRepository(driver, cwd);
      yield* commit(driver, cwd, "A", commitDate(0));

      const error = yield* Effect.flip(workflow.getCommitGraph({ cwd, refName: "-n2", limit: 10 }));
      assert.instanceOf(error, GitCommandError);
      assert.equal(error.reason, "ref_not_found");
    }).pipe(Effect.scoped, Effect.provide(gitWorkflowTestLayer)),
  );

  it.effect("fails outside a Git repository", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const workflow = yield* GitWorkflowService.GitWorkflowService;

      const error = yield* Effect.flip(
        workflow.getCommitGraph({ cwd, refName: "main", limit: 10 }),
      );
      assert.instanceOf(error, GitCommandError);
      assert.equal(error.command, "vcs-route");
    }).pipe(Effect.scoped, Effect.provide(gitWorkflowTestLayer)),
  );
});
