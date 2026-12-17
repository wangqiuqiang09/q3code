import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as FileSystem from "effect/FileSystem";

import {
  GitCommandError,
  type VcsGetCommitGraphResult,
  type VcsGraphAction,
} from "@t3tools/contracts";
import * as ServerConfig from "../../config.ts";
import * as VcsProcess from "../../vcs/VcsProcess.ts";
import { COMMIT_GRAPH_MAX_OUTPUT_BYTES } from "./commitGraph.ts";
import * as GitGraphService from "./GitGraphService.ts";
import * as GitVcsDriver from "../../vcs/GitVcsDriver.ts";
import * as VcsDriverRegistry from "../../vcs/VcsDriverRegistry.ts";

const gitGraphTestLayer = GitGraphService.layer.pipe(
  Layer.provide(VcsDriverRegistry.layer),
  Layer.provideMerge(GitVcsDriver.layer),
  Layer.provideMerge(VcsProcess.layer),
  Layer.provideMerge(
    ServerConfig.layerTest(process.cwd(), { prefix: "t3-git-graph-service-" }).pipe(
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

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))("GitGraphService", (it) => {
  it.effect("returns commits newest first with parents, refs and author", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const graphService = yield* GitGraphService.GitGraphService;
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

      const graph = yield* graphService.getCommitGraph({ cwd, refName: "main", limit: 10 });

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
    }).pipe(Effect.scoped, Effect.provide(gitGraphTestLayer)),
  );

  it.effect("pages with a cursor and stops at the end", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const graphService = yield* GitGraphService.GitGraphService;
      const driver = yield* GitVcsDriver.GitVcsDriver;
      const [s1, s2, s3, s4, s5] = yield* linearShas(driver, cwd, 5);

      const first = yield* graphService.getCommitGraph({ cwd, refName: "main", limit: 2 });
      assert.deepEqual(
        first.commits.map((entry) => entry.sha),
        [s1, s2],
      );
      assert.equal(first.nextCursor, 2);

      const second = yield* graphService.getCommitGraph({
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

      const last = yield* graphService.getCommitGraph({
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
    }).pipe(Effect.scoped, Effect.provide(gitGraphTestLayer)),
  );

  it.effect("reports exactly limit commits as the last page", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const graphService = yield* GitGraphService.GitGraphService;
      const driver = yield* GitVcsDriver.GitVcsDriver;
      const [s1, s2, s3, s4] = yield* linearShas(driver, cwd, 4);

      const first = yield* graphService.getCommitGraph({ cwd, refName: "main", limit: 2 });
      assert.deepEqual(
        first.commits.map((entry) => entry.sha),
        [s1, s2],
      );
      assert.equal(first.nextCursor, 2);

      const second = yield* graphService.getCommitGraph({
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
    }).pipe(Effect.scoped, Effect.provide(gitGraphTestLayer)),
  );

  it.effect("returns complete commits when git output is cut short", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const graphService = yield* GitGraphService.GitGraphService;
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

      const graph = yield* graphService.getCommitGraph({ cwd, refName: "main", limit: 10 });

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
    }).pipe(Effect.scoped, Effect.provide(gitGraphTestLayer)),
  );

  it.effect("refuses a ref name shaped like an option", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const graphService = yield* GitGraphService.GitGraphService;
      const driver = yield* GitVcsDriver.GitVcsDriver;
      yield* initRepository(driver, cwd);
      yield* commit(driver, cwd, "A", commitDate(0));

      const error = yield* Effect.flip(
        graphService.getCommitGraph({ cwd, refName: "-n2", limit: 10 }),
      );
      assert.instanceOf(error, GitCommandError);
      assert.equal(error.reason, "ref_not_found");
    }).pipe(Effect.scoped, Effect.provide(gitGraphTestLayer)),
  );

  it.effect("fails outside a Git repository", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-git-graph-" });
      const graphService = yield* GitGraphService.GitGraphService;

      const error = yield* Effect.flip(
        graphService.getCommitGraph({ cwd, refName: "main", limit: 10 }),
      );
      assert.instanceOf(error, GitCommandError);
      assert.equal(error.command, "vcs-route");
    }).pipe(Effect.scoped, Effect.provide(gitGraphTestLayer)),
  );
  it.effect("manages branch names, tags and stashes in a real repository", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "t3-graph-actions-" });
      const driver = yield* GitVcsDriver.GitVcsDriver;
      const graph = yield* GitGraphService.GitGraphService;
      const git = (...args: string[]) => runGit(driver, cwd, args);
      const run = (action: VcsGraphAction) => graph.runAction({ cwd, action });
      yield* initRepository(driver, cwd);
      yield* git("config", "user.name", "Fixture");
      yield* git("config", "user.email", "fixture@example.invalid");
      yield* commit(driver, cwd, "Base", commitDate(0));
      const sha = yield* headSha(driver, cwd);
      yield* branchAt(driver, cwd, "old", sha);
      const linked = yield* fs.makeTempDirectoryScoped({ prefix: "t3-graph-linked-" });
      yield* git("worktree", "add", linked, "old");
      const blocked = yield* Effect.flip(
        run({ kind: "rename-branch", ref: "old", name: "renamed" }),
      );
      assert.include(blocked.detail, "another worktree");
      yield* git("worktree", "remove", linked);
      yield* run({ kind: "rename-branch", ref: "old", name: "renamed" });
      assert.equal((yield* git("rev-parse", "refs/heads/renamed")).stdout.trim(), sha);
      yield* run({ kind: "delete-branch", ref: "renamed" });
      assert.equal((yield* git("branch", "--list", "old", "renamed")).stdout.trim(), "");
      yield* git("tag", "v1");
      const bare = `${cwd}/.git/remote.git`;
      yield* git("init", "--bare", bare);
      yield* git("remote", "add", "fixture", bare);
      yield* run({ kind: "push-tag", ref: "v1", remote: "fixture" });
      assert.include((yield* git("ls-remote", "--tags", "fixture")).stdout, `${sha}\trefs/tags/v1`);
      yield* run({ kind: "delete-tag", ref: "v1" });
      assert.equal((yield* git("tag", "--list")).stdout.trim(), "");

      const file = `${cwd}/untracked.txt`;
      yield* fs.writeFileString(file, "saved");
      yield* run({ kind: "stash-save", message: "first", includeUntracked: true });
      assert.isFalse(yield* fs.exists(file));
      const [first] = (yield* graph.readState(cwd)).stashes;
      assert.isDefined(first);
      yield* fs.writeFileString(file, "newer");
      yield* run({ kind: "stash-save", message: "second", includeUntracked: true });
      yield* Effect.flip(run({ kind: "stash-drop", selector: first.selector, sha: first.sha }));
      const [second, older] = (yield* graph.readState(cwd)).stashes;
      assert.isDefined(second);
      assert.isDefined(older);
      yield* run({ kind: "stash-drop", selector: second.selector, sha: second.sha });
      yield* run({ kind: "stash-apply", selector: first.selector, sha: first.sha });
      assert.equal(yield* fs.readFileString(file), "saved");
      yield* fs.remove(file);
      yield* run({ kind: "stash-pop", selector: first.selector, sha: first.sha });
      assert.equal(yield* fs.readFileString(file), "saved");
      assert.deepEqual((yield* graph.readState(cwd)).stashes, []);
    }).pipe(Effect.scoped, Effect.provide(gitGraphTestLayer)),
  );

  it.effect("detects conflicts, continues cherry-pick and aborts merge and rebase", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "t3-graph-sequences-" });
      const driver = yield* GitVcsDriver.GitVcsDriver;
      const graph = yield* GitGraphService.GitGraphService;
      const git = (...args: string[]) => runGit(driver, cwd, args);
      const run = (action: VcsGraphAction) => graph.runAction({ cwd, action });
      const file = `${cwd}/shared.txt`;
      const change = (content: string) =>
        Effect.gen(function* () {
          yield* fs.writeFileString(file, content);
          yield* git("add", "shared.txt");
          yield* git("commit", "-m", content);
          return yield* headSha(driver, cwd);
        });
      yield* initRepository(driver, cwd);
      yield* git("config", "user.name", "Fixture");
      yield* git("config", "user.email", "fixture@example.invalid");
      const base = yield* change("base");
      yield* git("switch", "-c", "incoming", base);
      const incoming = yield* change("incoming");
      yield* switchTo(driver, cwd, "main");
      const main = yield* change("main");
      for (const kind of ["merge", "rebase"] as const) {
        yield* Effect.flip(run({ kind, sha: incoming, expectedHead: main }));
        assert.equal((yield* graph.readState(cwd)).sequence, kind);
        yield* run({ kind: "abort", sequence: kind });
        assert.equal((yield* graph.readState(cwd)).sequence, null);
        assert.equal(yield* headSha(driver, cwd), main);
      }
      yield* Effect.flip(run({ kind: "cherry-pick", sha: incoming, expectedHead: main }));
      assert.equal((yield* graph.readState(cwd)).sequence, "cherry-pick");
      yield* fs.writeFileString(file, "resolved");
      yield* git("add", "shared.txt");
      yield* run({ kind: "continue", sequence: "cherry-pick" });
      assert.equal((yield* graph.readState(cwd)).sequence, null);
      const resolved = yield* headSha(driver, cwd);
      yield* run({ kind: "revert", sha: resolved, expectedHead: resolved });
      assert.equal(yield* fs.readFileString(file), "main");
      yield* Effect.flip(run({ kind: "merge", sha: incoming, expectedHead: main }));
      assert.equal((yield* graph.readState(cwd)).sequence, null);

      yield* git("switch", "-c", "merge-target", base);
      yield* run({ kind: "merge", sha: incoming, expectedHead: base });
      assert.equal(yield* headSha(driver, cwd), incoming);
      yield* git("switch", "-c", "rebase-target", base);
      yield* fs.writeFileString(`${cwd}/separate.txt`, "separate");
      yield* git("add", "separate.txt");
      yield* git("commit", "-m", "Separate change");
      const beforeRebase = yield* headSha(driver, cwd);
      yield* run({ kind: "rebase", sha: incoming, expectedHead: beforeRebase });
      assert.equal((yield* git("rev-parse", "HEAD^")).stdout.trim(), incoming);
    }).pipe(Effect.scoped, Effect.provide(gitGraphTestLayer)),
  );

  it.effect(
    "supports reset modes, detached commit checkout, remote tracking checkout, and force branch delete",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "t3-graph-more-" });
        const driver = yield* GitVcsDriver.GitVcsDriver;
        const graph = yield* GitGraphService.GitGraphService;
        const git = (...args: string[]) => runGit(driver, cwd, args);
        const run = (action: VcsGraphAction) => graph.runAction({ cwd, action });
        yield* initRepository(driver, cwd);
        yield* git("config", "user.name", "Fixture");
        yield* git("config", "user.email", "fixture@example.invalid");
        yield* fs.writeFileString(`${cwd}/file.txt`, "v1");
        yield* git("add", "file.txt");
        yield* git("commit", "-m", "v1");
        const first = yield* headSha(driver, cwd);

        yield* git("switch", "-c", "unmerged");
        yield* fs.writeFileString(`${cwd}/unmerged.txt`, "u");
        yield* git("add", "unmerged.txt");
        yield* git("commit", "-m", "unmerged");
        const unmergedHead = yield* headSha(driver, cwd);
        yield* git("remote", "add", "origin", cwd);
        yield* git("update-ref", "refs/remotes/origin/topic", unmergedHead);

        yield* switchTo(driver, cwd, "main");
        yield* Effect.flip(run({ kind: "delete-branch", ref: "unmerged", force: false }));
        yield* run({ kind: "delete-branch", ref: "unmerged", force: true });
        assert.equal((yield* git("branch", "--list", "unmerged")).stdout.trim(), "");

        yield* fs.writeFileString(`${cwd}/file.txt`, "v2");
        yield* git("add", "file.txt");
        yield* git("commit", "-m", "v2");
        const second = yield* headSha(driver, cwd);
        yield* Effect.flip(run({ kind: "reset", sha: first, expectedHead: first, mode: "soft" }));
        yield* run({ kind: "reset", sha: first, expectedHead: second, mode: "soft" });
        assert.equal(yield* headSha(driver, cwd), first);
        assert.equal(yield* fs.readFileString(`${cwd}/file.txt`), "v2");
        yield* run({ kind: "reset", sha: first, expectedHead: first, mode: "hard" });
        assert.equal(yield* fs.readFileString(`${cwd}/file.txt`), "v1");

        yield* run({ kind: "checkout-commit", sha: unmergedHead });
        assert.equal(yield* headSha(driver, cwd), unmergedHead);
        assert.equal(
          (yield* git("symbolic-ref", "--short", "-q", "HEAD").pipe(
            Effect.orElseSucceed(() => ({ stdout: "" })),
          )).stdout.trim(),
          "",
        );

        yield* run({ kind: "checkout-remote-branch", ref: "origin/topic" });
        assert.equal((yield* git("symbolic-ref", "--short", "HEAD")).stdout.trim(), "topic");
        assert.equal(
          (yield* git("rev-parse", "--abbrev-ref", "@{upstream}")).stdout.trim(),
          "origin/topic",
        );
        assert.equal(yield* headSha(driver, cwd), unmergedHead);
      }).pipe(Effect.scoped, Effect.provide(gitGraphTestLayer)),
  );
});
