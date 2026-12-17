import {
  GitCommandError,
  type VcsGraphAction,
  VcsGraphRepositoryState,
  type VcsGraphSequence,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { GitVcsDriver } from "../../vcs/GitVcsDriver.ts";
import { withGitCheckoutLease, withWorkspaceLease } from "../../workspace/workspaceLease.ts";

const SEQUENCE_PATHS: ReadonlyArray<readonly [VcsGraphSequence, string]> = [
  ["rebase", "rebase-merge"],
  ["rebase", "rebase-apply/rebasing"],
  ["merge", "MERGE_HEAD"],
  ["cherry-pick", "CHERRY_PICK_HEAD"],
  ["revert", "REVERT_HEAD"],
];
const decodeState = Schema.decodeUnknownOption(VcsGraphRepositoryState.fields.stashes);

export const makeGraphActions = Effect.fn("GitGraphService.makeGraphActions")(function* (
  git: GitVcsDriver["Service"],
) {
  const fs = yield* FileSystem.FileSystem;
  const operation = "GitGraphService.runAction";
  const fail = (cwd: string, detail: string) =>
    new GitCommandError({ operation, command: "git", cwd, detail });
  const execute = (cwd: string, args: ReadonlyArray<string>) =>
    git.execute({
      operation,
      cwd,
      args,
      ...(args[0] === "push" ? { pushes: true } : {}),
      timeoutMs: 120_000,
      env: { GIT_EDITOR: "true", GIT_SEQUENCE_EDITOR: "true", GIT_TERMINAL_PROMPT: "0" },
    });
  const readSequence = Effect.fn("GitGraphService.readSequence")(function* (cwd: string) {
    const paths = yield* execute(cwd, [
      "rev-parse",
      "--path-format=absolute",
      ...SEQUENCE_PATHS.flatMap(([, file]) => ["--git-path", file]),
    ]);
    const candidates = paths.stdout.trimEnd().split(/\r?\n/);
    for (const [index, [sequence]] of SEQUENCE_PATHS.entries()) {
      const file = candidates[index];
      if (
        file &&
        (yield* fs.exists(file).pipe(Effect.mapError((error) => fail(cwd, String(error)))))
      ) {
        return sequence;
      }
    }
    return null;
  });
  const readRemotes = (cwd: string) =>
    execute(cwd, ["remote"]).pipe(
      Effect.map((result) => result.stdout.split(/\r?\n/).filter(Boolean)),
    );
  const readState = Effect.fn("GitGraphService.readState")(function* (cwd: string) {
    const [sequence, remotes, stash] = yield* Effect.all(
      [
        readSequence(cwd),
        readRemotes(cwd),
        execute(cwd, ["stash", "list", "-z", "-n", "101", "--format=%gd%x00%H%x00%gs"]),
      ],
      { concurrency: 3 },
    );
    const fields = stash.stdout.split("\0");
    const rows = [];
    for (let index = 0; index + 3 < fields.length; index += 3) {
      rows.push({ selector: fields[index], sha: fields[index + 1], subject: fields[index + 2] });
    }
    const stashes = Option.getOrNull(decodeState(rows));
    if (stashes === null) return yield* fail(cwd, "Could not read the stash list.");
    return {
      sequence,
      remotes,
      stashes: stashes.slice(0, 100),
      truncated: stash.stdoutTruncated || stashes.length > 100,
    } satisfies VcsGraphRepositoryState;
  });

  const run = Effect.fn("GitGraphService.runActionLocked")(function* (
    cwd: string,
    action: VcsGraphAction,
  ) {
    const sequence = yield* readSequence(cwd);
    if (action.kind === "continue" || action.kind === "abort") {
      if (sequence !== action.sequence)
        return yield* fail(cwd, "The Git operation is no longer in progress.");
      yield* execute(cwd, [action.sequence, `--${action.kind}`]);
      return;
    }
    if (sequence !== null)
      return yield* fail(cwd, "Continue or abort the current Git operation first.");

    switch (action.kind) {
      case "merge":
      case "rebase":
      case "cherry-pick":
      case "revert":
      case "reset": {
        const head = yield* execute(cwd, ["rev-parse", "--verify", "HEAD"]);
        if (head.stdout.trim() !== action.expectedHead) {
          return yield* fail(
            cwd,
            "HEAD changed. Refresh the graph and confirm the operation again.",
          );
        }
        const target = yield* execute(cwd, [
          "rev-parse",
          "--verify",
          "--end-of-options",
          `${action.sha}^{commit}`,
        ]);
        const sha = target.stdout.trim();
        if (action.kind === "merge") {
          yield* execute(cwd, ["merge", "--no-edit", "--", sha]);
        } else if (action.kind === "rebase") {
          yield* execute(cwd, ["rebase", "--", sha]);
        } else if (action.kind === "reset") {
          yield* execute(cwd, ["reset", `--${action.mode}`, sha, "--"]);
        } else {
          yield* execute(cwd, [
            action.kind,
            ...(action.kind === "revert" ? ["--no-edit"] : []),
            ...(action.mainline !== undefined ? ["-m", String(action.mainline)] : []),
            "--",
            sha,
          ]);
        }
        return;
      }
      case "checkout-commit": {
        const target = yield* execute(cwd, [
          "rev-parse",
          "--verify",
          "--end-of-options",
          `${action.sha}^{commit}`,
        ]);
        yield* execute(cwd, ["checkout", "--detach", target.stdout.trim(), "--"]);
        return;
      }
      case "checkout-remote-branch": {
        const ref = `refs/remotes/${action.ref}`;
        yield* execute(cwd, ["check-ref-format", ref]);
        yield* execute(cwd, ["rev-parse", "--verify", "--end-of-options", ref]);
        yield* execute(cwd, ["checkout", "--track", ref, "--"]);
        return;
      }
      case "rename-branch": {
        const worktrees = yield* execute(cwd, ["worktree", "list", "--porcelain", "-z"]);
        if (worktrees.stdoutTruncated)
          return yield* fail(cwd, "Could not check all linked worktrees.");
        for (const record of worktrees.stdout.split("\0\0")) {
          const [folder, ...fields] = record.split("\0");
          if (
            !folder?.startsWith("worktree ") ||
            !fields.includes(`branch refs/heads/${action.ref}`)
          )
            continue;
          const path = folder.slice("worktree ".length);
          const root = yield* fs.realPath(path).pipe(Effect.orElseSucceed(() => path));
          if (root !== cwd)
            return yield* fail(
              cwd,
              "This branch is checked out in another worktree. Rename it from that worktree.",
            );
        }
        yield* git.renameBranch({
          cwd,
          oldBranch: action.ref,
          newBranch: action.name,
          exactName: true,
        });
        return;
      }
      case "delete-branch":
        yield* git.deleteLocalBranch({ cwd, refName: action.ref, force: action.force === true });
        return;
      case "delete-tag":
        yield* execute(cwd, ["tag", "-d", "--", action.ref]);
        return;
      case "push-tag": {
        if (!(yield* readRemotes(cwd)).includes(action.remote)) {
          return yield* fail(cwd, "The selected remote no longer exists.");
        }
        const ref = `refs/tags/${action.ref}`;
        yield* execute(cwd, ["check-ref-format", ref]);
        yield* execute(cwd, ["push", "--", action.remote, `${ref}:${ref}`]);
        return;
      }
      case "stash-save":
        yield* execute(cwd, [
          "stash",
          "push",
          ...(action.includeUntracked ? ["--include-untracked"] : []),
          ...(action.message ? ["--message", action.message] : []),
          "--",
        ]);
        return;
      case "stash-apply":
      case "stash-pop":
      case "stash-drop": {
        const expected = yield* execute(cwd, [
          "rev-parse",
          "--verify",
          "--end-of-options",
          action.selector,
        ]);
        if (expected.stdout.trim() !== action.sha)
          return yield* fail(cwd, "The stash changed. Refresh the list and select it again.");
        const command =
          action.kind === "stash-apply" ? "apply" : action.kind === "stash-pop" ? "pop" : "drop";
        yield* execute(cwd, [
          "stash",
          command,
          ...(command === "drop" ? [] : ["--index"]),
          "--",
          command === "apply" ? action.sha : action.selector,
        ]);
        return;
      }
    }
  });

  const runAction = Effect.fn("GitGraphService.runAction")(function* (
    cwd: string,
    action: VcsGraphAction,
  ) {
    const root = yield* fs.realPath(cwd).pipe(Effect.orElseSucceed(() => cwd));
    const apply = run(root, action);
    const sharedStash = action.kind.startsWith("stash-");
    const serialized = sharedStash
      ? execute(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).pipe(
          Effect.flatMap(({ stdout }) => withWorkspaceLease(stdout.trimEnd(), apply)),
        )
      : apply;
    yield* withGitCheckoutLease(root, serialized).pipe(Effect.ensuring(git.invalidateRefs(root)));
  });
  return { readState, runAction };
});
