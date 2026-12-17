import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import {
  GitCommandError,
  type VcsFetchGraphRemotesInput,
  type VcsGetCommitGraphInput,
  type VcsGetCommitGraphResult,
  type VcsGraphActionInput,
  type VcsGraphRepositoryState,
} from "@t3tools/contracts";

import * as GitVcsDriver from "../../vcs/GitVcsDriver.ts";
import * as VcsDriverRegistry from "../../vcs/VcsDriverRegistry.ts";
import { makeGraphActions } from "./graphActions.ts";
import {
  COMMIT_GRAPH_LOG_FORMAT,
  COMMIT_GRAPH_MAX_OUTPUT_BYTES,
  COMMIT_GRAPH_REF_FORMAT,
  attachCommitRefs,
  parseCommitGraphLog,
  parseCommitRefLines,
} from "./commitGraph.ts";

export class GitGraphService extends Context.Service<
  GitGraphService,
  {
    readonly readState: (cwd: string) => Effect.Effect<VcsGraphRepositoryState, GitCommandError>;
    readonly runAction: (input: VcsGraphActionInput) => Effect.Effect<void, GitCommandError>;
    readonly fetchRemotes: (
      input: VcsFetchGraphRemotesInput,
    ) => Effect.Effect<void, GitCommandError>;
    readonly getCommitGraph: (
      input: VcsGetCommitGraphInput,
    ) => Effect.Effect<VcsGetCommitGraphResult, GitCommandError>;
  }
>()("t3/qqcode/gitGraph/GitGraphService") {}

const make = Effect.gen(function* () {
  const registry = yield* VcsDriverRegistry.VcsDriverRegistry;
  const git = yield* GitVcsDriver.GitVcsDriver;
  const actions = yield* makeGraphActions(git);

  const resolveRoot = (cwd: string, operation: string) =>
    registry.resolve({ cwd, requestedKind: "git" }).pipe(
      Effect.map(({ repository }) => repository.rootPath),
      Effect.mapError(
        (cause) =>
          new GitCommandError({
            operation,
            command: "vcs-route",
            cwd,
            detail:
              cause._tag === "VcsRepositoryDetectionError" ||
              cause._tag === "VcsUnsupportedOperationError"
                ? cause.detail
                : "Failed to resolve the Git repository.",
            cause,
          }),
      ),
    );

  return GitGraphService.of({
    readState: Effect.fn("GitGraphService.readRepositoryState")(function* (cwd) {
      const root = yield* resolveRoot(cwd, "GitGraphService.readRepositoryState");
      return yield* actions.readState(root);
    }),
    runAction: Effect.fn("GitGraphService.runRepositoryAction")(function* (input) {
      const root = yield* resolveRoot(input.cwd, "GitGraphService.runRepositoryAction");
      yield* actions.runAction(root, input.action);
    }),
    fetchRemotes: Effect.fn("GitGraphService.fetchRemotes")(function* (input) {
      const operation = "GitGraphService.fetchRemotes";
      const cwd = yield* resolveRoot(input.cwd, operation);
      const list = yield* git.execute({ operation, cwd, args: ["remote"] });
      const remotes = list.stdout.split(/\r?\n/).filter(Boolean);
      if (list.stdoutTruncated || remotes.length === 0) {
        return yield* new GitCommandError({
          operation,
          command: "git remote",
          cwd,
          detail: list.stdoutTruncated
            ? "Could not read all Git remotes."
            : "This repository has no Git remotes.",
        });
      }
      yield* Effect.forEach(remotes, (remoteName) => git.fetchRemote({ cwd, remoteName }), {
        discard: true,
      });
    }),
    getCommitGraph: Effect.fn("GitGraphService.getCommitGraph")(function* (input) {
      const operation = "GitGraphService.getCommitGraph";
      const cwd = yield* resolveRoot(input.cwd, operation);
      const skip = input.cursor ?? 0;
      const revisions =
        input.scope?.kind === "all"
          ? [
              "--branches",
              "--tags",
              ...(input.scope.includeRemote ? ["--remotes"] : []),
              "--ignore-missing",
              "--end-of-options",
              "HEAD",
            ]
          : [
              ...(input.scope?.refs.length === 1 && input.scope.refs[0] === "HEAD"
                ? ["--ignore-missing"]
                : []),
              "--end-of-options",
              ...(input.scope?.refs ?? [input.refName]),
            ];
      const [log, refs] = yield* Effect.all(
        [
          git.execute({
            operation: `${operation}.log`,
            cwd,
            args: [
              "log",
              "-z",
              "--topo-order",
              "--parents",
              "--no-notes",
              "--no-show-signature",
              "--encoding=UTF-8",
              `--format=${COMMIT_GRAPH_LOG_FORMAT}`,
              `--skip=${skip}`,
              `--max-count=${input.limit + 1}`,
              ...revisions,
              "--",
            ],
            maxOutputBytes: COMMIT_GRAPH_MAX_OUTPUT_BYTES,
            appendTruncationMarker: true,
            stopAtOutputLimit: true,
          }),
          git.execute({
            operation: `${operation}.refs`,
            cwd,
            args: [
              "for-each-ref",
              `--format=${COMMIT_GRAPH_REF_FORMAT}`,
              "refs/heads",
              ...(input.scope?.kind === "all" && !input.scope.includeRemote
                ? []
                : ["refs/remotes"]),
              "refs/tags",
            ],
            maxOutputBytes: COMMIT_GRAPH_MAX_OUTPUT_BYTES,
            appendTruncationMarker: true,
            stopAtOutputLimit: true,
          }),
        ],
        { concurrency: 2 },
      );
      const parsed = parseCommitGraphLog(log.stdout, log.stdoutTruncated);
      const parsedRefs = parseCommitRefLines(refs.stdout, refs.stdoutTruncated);
      if (parsed.malformed || parsedRefs.malformed) {
        return yield* new GitCommandError({
          operation,
          command: "git log",
          cwd,
          detail: "Could not read the commit graph.",
        });
      }
      return {
        commits: attachCommitRefs(parsed.commits.slice(0, input.limit), parsedRefs),
        nextCursor:
          parsed.commits.length > input.limit
            ? skip + input.limit
            : log.stdoutTruncated && parsed.commits.length > 0
              ? skip + parsed.commits.length
              : null,
        truncated: log.stdoutTruncated || refs.stdoutTruncated,
        ...(input.scope === undefined ? {} : { scopeApplied: true }),
      };
    }),
  });
});

export const layer = Layer.effect(GitGraphService, make);
