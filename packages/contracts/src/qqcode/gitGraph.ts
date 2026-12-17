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

export const VcsGetCommitGraphInput = Schema.Struct({
  cwd: NonBlankString,
  refName: GitRefName,
  limit: PositiveInt.check(Schema.isLessThanOrEqualTo(VCS_COMMIT_GRAPH_MAX_LIMIT)),
  cursor: Schema.optional(NonNegativeInt),
});

export const VcsGetCommitGraphResult = Schema.Struct({
  commits: Schema.Array(VcsCommitGraphCommit),
  nextCursor: NonNegativeInt.pipe(Schema.NullOr),
  truncated: Schema.Boolean,
});

export type VcsCommitRef = typeof VcsCommitRef.Type;
export type VcsCommitGraphCommit = typeof VcsCommitGraphCommit.Type;
export type VcsGetCommitGraphInput = typeof VcsGetCommitGraphInput.Type;
export type VcsGetCommitGraphResult = typeof VcsGetCommitGraphResult.Type;
