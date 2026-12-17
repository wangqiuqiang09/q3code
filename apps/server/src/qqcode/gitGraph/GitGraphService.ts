import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import {
  GitCommandError,
  type VcsGetCommitGraphInput,
  type VcsGetCommitGraphResult,
} from "@t3tools/contracts";

import * as GitVcsDriver from "../../vcs/GitVcsDriver.ts";
import * as VcsDriverRegistry from "../../vcs/VcsDriverRegistry.ts";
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
    readonly getCommitGraph: (
      input: VcsGetCommitGraphInput,
    ) => Effect.Effect<VcsGetCommitGraphResult, GitCommandError>;
  }
>()("t3/qqcode/gitGraph/GitGraphService") {}

const make = Effect.gen(function* () {
  const registry = yield* VcsDriverRegistry.VcsDriverRegistry;
  const git = yield* GitVcsDriver.GitVcsDriver;

  return GitGraphService.of({
    getCommitGraph: Effect.fn("GitGraphService.getCommitGraph")(function* (input) {
      const operation = "GitGraphService.getCommitGraph";
      const { repository } = yield* registry.resolve({ cwd: input.cwd }).pipe(
        Effect.mapError(
          (cause) =>
            new GitCommandError({
              operation,
              command: "vcs-route",
              cwd: input.cwd,
              detail:
                cause._tag === "VcsRepositoryDetectionError"
                  ? cause.detail
                  : "Failed to resolve the VCS driver for this Git command.",
              cause,
            }),
        ),
      );
      const cwd = repository.rootPath;
      const skip = input.cursor ?? 0;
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
              "--end-of-options",
              input.refName,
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
              "refs/remotes",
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
        nextCursor: parsed.commits.length > input.limit ? skip + input.limit : null,
        truncated: log.stdoutTruncated || refs.stdoutTruncated,
      };
    }),
  });
});

export const layer = Layer.effect(GitGraphService, make);
