import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { msg, useMessages } from "gt-react";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
import { useState } from "react";

import { appAtomRegistry } from "../rpc/atomRegistry";
import {
  COMMIT_GRAPH_PAGE_LIMIT,
  commitGraphTargetKey,
  mergeCommitGraphPages,
  type CommitGraphPages,
  type CommitGraphTarget,
} from "./commitGraphPages.logic";
import { vcsEnvironment } from "./vcs";

const INITIAL_COMMIT_GRAPH_CURSORS = [undefined] as const;
const EMPTY_COMMIT_GRAPH_PAGES: CommitGraphPages = {
  commits: [],
  nextCursor: null,
  truncated: false,
};

function commitGraphPageAtom(targetKey: string, cursor: number | undefined) {
  const [environmentId, cwd, refName] = JSON.parse(targetKey) as [EnvironmentId, string, string];
  return vcsEnvironment.commitGraph({
    environmentId,
    input: {
      cwd,
      refName,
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
  const failed = results.find((result) => result._tag === "Failure");
  const isPending = results.some((result) => result.waiting);
  const isLoadingFirstPage = values.length === 0 && isPending && failed === undefined;
  const isFetchingNextPage =
    results.length > 1 && results.at(-1)?.waiting === true && values.length > 0;
  const error =
    failed?._tag === "Failure"
      ? (errorDisplayMessage(Cause.squash(failed.cause), resolve) ??
        resolve(msg("Failed to load the commit graph.")))
      : null;
  const refresh = () => {
    setPagination({ targetKey, cursors: INITIAL_COMMIT_GRAPH_CURSORS });
    if (targetKey !== null) {
      appAtomRegistry.refresh(commitGraphPageAtom(targetKey, undefined));
    }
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
        ? { targetKey, cursors: currentCursors }
        : { targetKey, cursors: [...currentCursors, nextCursor] };
    });
  };

  return {
    commits: merged.commits,
    nextCursor,
    truncated: merged.truncated,
    error,
    isPending,
    isLoadingFirstPage,
    isFetchingNextPage,
    refresh,
    loadNext,
  };
}
