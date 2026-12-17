import type {
  EnvironmentId,
  VcsCommitGraphCommit,
  VcsCommitGraphScope,
  VcsGetCommitGraphResult,
} from "@t3tools/contracts";

export const COMMIT_GRAPH_PAGE_LIMIT = 100;

export interface CommitGraphTarget {
  readonly environmentId: EnvironmentId | null;
  readonly cwd: string | null;
  readonly refName: string | null;
  readonly scope?: VcsCommitGraphScope;
}

export function commitGraphTargetKey(target: CommitGraphTarget): string | null {
  const { environmentId, cwd, refName } = target;
  return environmentId === null || cwd === null || refName === null
    ? null
    : JSON.stringify([environmentId, cwd, refName, ...(target.scope ? [target.scope] : [])]);
}

export interface CommitGraphPages {
  readonly commits: ReadonlyArray<VcsCommitGraphCommit>;
  readonly nextCursor: number | null;
  readonly truncated: boolean;
}

export function mergeCommitGraphPages(
  pages: ReadonlyArray<VcsGetCommitGraphResult>,
): CommitGraphPages {
  const seen = new Set<string>();
  const commits: Array<VcsCommitGraphCommit> = [];
  for (const page of pages) {
    for (const commit of page.commits) {
      if (seen.has(commit.sha)) continue;
      seen.add(commit.sha);
      commits.push(commit);
    }
  }
  return {
    commits,
    nextCursor: pages.at(-1)?.nextCursor ?? null,
    truncated: pages.some((page) => page.truncated),
  };
}
