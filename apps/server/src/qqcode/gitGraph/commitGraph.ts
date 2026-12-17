import type { VcsCommitGraphCommit, VcsCommitRef } from "@t3tools/contracts";

export const COMMIT_GRAPH_LOG_FORMAT = "%H%x00%P%x00%s%x00%b%x00%an%x00%ae%x00%cI";
export const COMMIT_GRAPH_REF_FORMAT =
  "%(if)%(*objectname)%(then)%(*objectname)%(else)%(objectname)%(end)%00%(refname)";
export const COMMIT_GRAPH_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

export type CommitGraphLogCommit = Omit<VcsCommitGraphCommit, "refs">;
export interface CommitGraphLog {
  readonly commits: ReadonlyArray<CommitGraphLogCommit>;
  readonly malformed: boolean;
}
export interface CommitGraphRefs {
  readonly bySha: ReadonlyMap<string, ReadonlyArray<VcsCommitRef>>;
  readonly malformed: boolean;
}

const OBJECT_ID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const COMMITTED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:[+-]\d{2}:\d{2}|Z)$/;
const LOG_FIELDS_PER_COMMIT = 7;
const REMOTE_SYMBOLIC_REF = /^refs\/remotes\/[^/]+\/HEAD$/;
const REF_NAMESPACES = [
  { prefix: "refs/heads/", kind: "local" },
  { prefix: "refs/remotes/", kind: "remote" },
  { prefix: "refs/tags/", kind: "tag" },
] as const;

const MALFORMED_LOG: CommitGraphLog = { commits: [], malformed: true };

function readLogCommit(fields: ReadonlyArray<string>): CommitGraphLogCommit | undefined {
  const [
    sha = "",
    parentsField = "",
    subject = "",
    body = "",
    authorName = "",
    authorEmail = "",
    committedAt = "",
  ] = fields;
  const parents = parentsField.split(" ").filter((parent) => parent !== "");
  if (!OBJECT_ID.test(sha) || !parents.every((parent) => OBJECT_ID.test(parent))) return undefined;
  if (!COMMITTED_AT.test(committedAt)) return undefined;
  return { sha, parents, subject, body, authorName, authorEmail, committedAt };
}

export function parseCommitGraphLog(stdout: string, truncated: boolean): CommitGraphLog {
  const fields = stdout.split("\0");
  // `git log -z` terminates every record with NUL, which leaves a trailing empty element.
  if (fields[fields.length - 1] === "") fields.pop();
  if (!truncated && fields.length % LOG_FIELDS_PER_COMMIT !== 0) return MALFORMED_LOG;
  const commitCount = Math.floor(fields.length / LOG_FIELDS_PER_COMMIT);
  const commits: Array<CommitGraphLogCommit> = [];
  for (let index = 0; index < commitCount; index++) {
    const commit = readLogCommit(
      fields.slice(index * LOG_FIELDS_PER_COMMIT, (index + 1) * LOG_FIELDS_PER_COMMIT),
    );
    if (commit === undefined) {
      if (truncated && index === commitCount - 1) break;
      return MALFORMED_LOG;
    }
    commits.push(commit);
  }
  return { commits, malformed: false };
}

export function parseCommitRefLines(stdout: string, truncated: boolean): CommitGraphRefs {
  const lines = stdout.split("\n");
  // `git for-each-ref` ends every line with a newline; only a truncated read leaves a partial line.
  if (lines[lines.length - 1] === "" || truncated) lines.pop();
  const bySha = new Map<string, Array<VcsCommitRef>>();
  for (const line of lines) {
    const parts = line.split("\0");
    const sha = parts[0] ?? "";
    const refName = parts[1] ?? "";
    if (parts.length !== 2 || !OBJECT_ID.test(sha)) return { bySha: new Map(), malformed: true };
    if (REMOTE_SYMBOLIC_REF.test(refName)) continue;
    const namespace = REF_NAMESPACES.find((candidate) => refName.startsWith(candidate.prefix));
    if (namespace === undefined) continue;
    const refs = bySha.get(sha) ?? [];
    refs.push({ kind: namespace.kind, name: refName.slice(namespace.prefix.length) });
    bySha.set(sha, refs);
  }
  return { bySha, malformed: false };
}

export function attachCommitRefs(
  commits: ReadonlyArray<CommitGraphLogCommit>,
  refs: CommitGraphRefs,
): ReadonlyArray<VcsCommitGraphCommit> {
  return commits.map((commit) => ({ ...commit, refs: refs.bySha.get(commit.sha) ?? [] }));
}
