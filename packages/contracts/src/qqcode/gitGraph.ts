import * as Schema from "effect/Schema";
import {
  GitRefName,
  IsoDateTime,
  NonBlankString,
  NonNegativeInt,
  PositiveInt,
  TrimmedNonEmptyString,
} from "../baseSchemas.ts";

export const VCS_COMMIT_GRAPH_MAX_LIMIT = 200;

export const VcsCommitRef = Schema.Struct({
  kind: Schema.Literals(["local", "remote", "tag"]),
  name: GitRefName,
});

export const VcsCommitGraphCommit = Schema.Struct({
  sha: TrimmedNonEmptyString,
  parents: Schema.Array(TrimmedNonEmptyString),
  subject: Schema.String,
  body: Schema.String,
  authorName: Schema.String,
  authorEmail: Schema.String,
  committedAt: IsoDateTime,
  refs: Schema.Array(VcsCommitRef),
});

export const VcsCommitGraphScope = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("all"), includeRemote: Schema.Boolean }),
  Schema.Struct({
    kind: Schema.Literal("refs"),
    refs: Schema.Array(GitRefName).check(Schema.isMinLength(1), Schema.isMaxLength(32)),
  }),
]);
export type VcsCommitGraphScope = typeof VcsCommitGraphScope.Type;

export const VcsGetCommitGraphInput = Schema.Struct({
  cwd: NonBlankString,
  refName: GitRefName,
  scope: Schema.optionalKey(VcsCommitGraphScope),
  limit: PositiveInt.check(Schema.isLessThanOrEqualTo(VCS_COMMIT_GRAPH_MAX_LIMIT)),
  cursor: Schema.optional(NonNegativeInt),
});

export const VcsGetCommitGraphResult = Schema.Struct({
  commits: Schema.Array(VcsCommitGraphCommit),
  nextCursor: NonNegativeInt.pipe(Schema.NullOr),
  truncated: Schema.Boolean,
  scopeApplied: Schema.optionalKey(Schema.Boolean),
});

export type VcsCommitRef = typeof VcsCommitRef.Type;
export type VcsCommitGraphCommit = typeof VcsCommitGraphCommit.Type;
export type VcsGetCommitGraphInput = typeof VcsGetCommitGraphInput.Type;
export type VcsGetCommitGraphResult = typeof VcsGetCommitGraphResult.Type;

export const VcsFetchGraphRemotesInput = Schema.Struct({ cwd: NonBlankString });
export type VcsFetchGraphRemotesInput = typeof VcsFetchGraphRemotesInput.Type;

const GraphObjectId = Schema.String.check(Schema.isPattern(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/));
export const VcsGraphSequence = Schema.Literals(["merge", "rebase", "cherry-pick", "revert"]);
export type VcsGraphSequence = typeof VcsGraphSequence.Type;
export const VcsGraphResetMode = Schema.Literals(["soft", "mixed", "hard"]);
export type VcsGraphResetMode = typeof VcsGraphResetMode.Type;

const VcsGraphStash = Schema.Struct({
  selector: Schema.String.check(Schema.isPattern(/^stash@\{[0-9]+\}$/)),
  sha: GraphObjectId,
  subject: Schema.String,
});

export const VcsGraphRepositoryInput = Schema.Struct({ cwd: NonBlankString });

export const VcsGraphRepositoryState = Schema.Struct({
  sequence: Schema.NullOr(VcsGraphSequence),
  stashes: Schema.Array(VcsGraphStash),
  remotes: Schema.Array(GitRefName),
  truncated: Schema.Boolean,
});
export type VcsGraphRepositoryState = typeof VcsGraphRepositoryState.Type;

export const VcsGraphAction = Schema.Union([
  Schema.Struct({
    kind: VcsGraphSequence,
    sha: GraphObjectId,
    expectedHead: GraphObjectId,
    mainline: Schema.optionalKey(PositiveInt),
  }),
  Schema.Struct({
    kind: Schema.Literal("reset"),
    sha: GraphObjectId,
    expectedHead: GraphObjectId,
    mode: VcsGraphResetMode,
  }),
  Schema.Struct({ kind: Schema.Literal("checkout-commit"), sha: GraphObjectId }),
  Schema.Struct({ kind: Schema.Literal("checkout-remote-branch"), ref: GitRefName }),
  Schema.Struct({ kind: Schema.Literals(["continue", "abort"]), sequence: VcsGraphSequence }),
  Schema.Struct({ kind: Schema.Literal("rename-branch"), ref: GitRefName, name: GitRefName }),
  Schema.Struct({
    kind: Schema.Literal("delete-branch"),
    ref: GitRefName,
    force: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({ kind: Schema.Literal("delete-tag"), ref: GitRefName }),
  Schema.Struct({ kind: Schema.Literal("push-tag"), ref: GitRefName, remote: GitRefName }),
  Schema.Struct({
    kind: Schema.Literal("stash-save"),
    message: Schema.String,
    includeUntracked: Schema.Boolean,
  }),
  Schema.Struct({
    kind: Schema.Literals(["stash-apply", "stash-pop", "stash-drop"]),
    selector: VcsGraphStash.fields.selector,
    sha: GraphObjectId,
  }),
]);
export type VcsGraphAction = typeof VcsGraphAction.Type;

export const VcsGraphActionInput = Schema.Struct({
  cwd: NonBlankString,
  action: VcsGraphAction,
});
export type VcsGraphActionInput = typeof VcsGraphActionInput.Type;
