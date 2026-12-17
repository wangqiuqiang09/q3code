import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, VcsCommitGraphScope } from "@t3tools/contracts";
import { msg, useMessages } from "gt-react";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
import { useState } from "react";

import { appAtomRegistry } from "../../rpc/atomRegistry";
import {
  COMMIT_GRAPH_PAGE_LIMIT,
  commitGraphTargetKey,
  mergeCommitGraphPages,
  type CommitGraphPages,
  type CommitGraphTarget,
} from "./commitGraphPages.logic";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import { WS_METHODS } from "@t3tools/contracts";

import { connectionAtomRuntime } from "../../connection/runtime";

const commitGraphQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "environment-data:vcs:commit-graph",
  tag: WS_METHODS.vcsGetCommitGraph,
  staleTimeMs: 5_000,
});

const INITIAL_COMMIT_GRAPH_CURSORS = [undefined] as const;
const EMPTY_COMMIT_GRAPH_PAGES: CommitGraphPages = {
  commits: [],
  nextCursor: null,
  truncated: false,
};

function commitGraphPageAtom(targetKey: string, cursor: number | undefined) {
  const [environmentId, cwd, refName, scope] = JSON.parse(targetKey) as [
    EnvironmentId,
    string,
    string,
    VcsCommitGraphScope?,
  ];
  return commitGraphQuery({
    environmentId,
    input: {
      cwd,
      refName,
      ...(scope ? { scope } : {}),
      limit: COMMIT_GRAPH_PAGE_LIMIT,
      ...(cursor === undefined ? {} : { cursor }),
    },
  });
}

const EMPTY_COMMIT_GRAPH_PAGE_ATOMS = Atom.make<
  ReadonlyArray<Atom.Type<ReturnType<typeof commitGraphPageAtom>>>
>([]).pipe(Atom.withLabel("web:commit-graph-pages:empty"));

const commitGraphPagesAtom = Atom.family((pagesKey: string) => {
  const [targetKey, cursors] = JSON.parse(pagesKey) as [string, Array<number | null>];
  const pageAtoms = cursors.map((cursor) => commitGraphPageAtom(targetKey, cursor ?? undefined));
  return Atom.make((get) => pageAtoms.map((atom) => get(atom))).pipe(
    Atom.withLabel(`web:commit-graph-pages:${pagesKey}`),
  );
});

export function useCommitGraphPages(target: CommitGraphTarget) {
  const resolve = useMessages();
  // Leave unkeyed; a changed target already falls back to the initial cursors, and a seeded key would break caching across the hook.
  const [pagination, setPagination] = useState<{
    readonly targetKey: string | null;
    readonly cursors: ReadonlyArray<number | undefined>;
  }>({
    targetKey: null,
    cursors: INITIAL_COMMIT_GRAPH_CURSORS,
  });
  const targetKey = commitGraphTargetKey(target);
  const cursors =
    pagination.targetKey === targetKey ? pagination.cursors : INITIAL_COMMIT_GRAPH_CURSORS;
  const pagesKey = targetKey === null ? null : JSON.stringify([targetKey, cursors]);
  const results = useAtomValue(
    pagesKey === null ? EMPTY_COMMIT_GRAPH_PAGE_ATOMS : commitGraphPagesAtom(pagesKey),
  );
  const values = results.flatMap((result) => {
    const value = AsyncResult.getOrElse(result, () => null);
    return value === null ? [] : [value];
  });
  const merged = values.length === 0 ? EMPTY_COMMIT_GRAPH_PAGES : mergeCommitGraphPages(values);
  const firstPageFailed = results[0]?._tag === "Failure" ? results[0] : null;
  const failedPageIndex = results.findIndex(
    (result, index) => index > 0 && result._tag === "Failure",
  );
  const failedNextPage = failedPageIndex === -1 ? null : results[failedPageIndex];
  const isPending = results.some((result) => result.waiting);
  const isLoadingFirstPage = values.length === 0 && isPending && firstPageFailed === null;
  const isFetchingNextPage =
    results.length > 1 && results.at(-1)?.waiting === true && values.length > 0;
  const error =
    firstPageFailed?._tag === "Failure"
      ? (errorDisplayMessage(Cause.squash(firstPageFailed.cause), resolve) ??
        resolve(msg("Failed to load the commit graph.")))
      : null;
  const nextPageError =
    failedNextPage?._tag === "Failure"
      ? (errorDisplayMessage(Cause.squash(failedNextPage.cause), resolve) ??
        resolve(msg("Failed to load the commit graph.")))
      : null;
  const refresh = (refNameOverride?: string | null) => {
    const key =
      refNameOverride === undefined
        ? targetKey
        : commitGraphTargetKey({ ...target, refName: refNameOverride });
    setPagination({ targetKey: key, cursors: INITIAL_COMMIT_GRAPH_CURSORS });
    if (key !== null) {
      appAtomRegistry.refresh(commitGraphPageAtom(key, undefined));
    }
  };
  const retryNextPage = () => {
    if (targetKey === null || failedPageIndex === -1) {
      return;
    }
    const cursor = cursors[failedPageIndex];
    if (cursor === undefined) {
      return;
    }
    appAtomRegistry.refresh(commitGraphPageAtom(targetKey, cursor));
  };
  const nextCursor = merged.nextCursor;
  const loadNext = () => {
    if (targetKey === null || nextCursor === null) {
      return;
    }
    setPagination((current) => {
      const currentCursors =
        current.targetKey === targetKey ? current.cursors : INITIAL_COMMIT_GRAPH_CURSORS;
      return currentCursors.includes(nextCursor)
        ? current
        : { targetKey, cursors: [...currentCursors, nextCursor] };
    });
  };

  return {
    commits: merged.commits,
    scopeApplied: values[0]?.scopeApplied === true,
    scopeUnsupported:
      target.scope !== undefined && values[0] !== undefined && values[0].scopeApplied !== true,
    nextCursor,
    truncated: merged.truncated,
    error,
    nextPageError,
    isPending,
    isLoadingFirstPage,
    isFetchingNextPage,
    refresh,
    retryNextPage,
    loadNext,
  };
}
