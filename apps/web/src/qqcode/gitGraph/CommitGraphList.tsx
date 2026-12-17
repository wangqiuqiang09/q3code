import type { VcsCommitGraphCommit } from "@t3tools/contracts";
import { LegendList, type LegendListRef } from "@legendapp/list/react";
import { T } from "gt-react";
import type { RefObject } from "react";

import { Button } from "../../components/ui/button";
import { Spinner } from "../../components/ui/spinner";
import { layoutCommitGraph } from "./commitGraphLayout";
import {
  CommitGraphRow,
  LANE_WIDTH,
  MAX_GRAPH_WIDTH,
  MIN_LANE_WIDTH,
  ROW_HEIGHT,
} from "./CommitGraphRow";

interface CommitGraphListProps {
  readonly listRef: RefObject<LegendListRef | null>;
  readonly commits: ReadonlyArray<VcsCommitGraphCommit>;
  readonly headSha: string | null;
  readonly selectedSha: string | null;
  readonly comparisonBaseSha: string | null;
  readonly matches: ReadonlyArray<number>;
  readonly onOpenMenu: (
    sha: string,
    x: number,
    y: number,
    source: "mouse" | "keyboard",
  ) => Promise<void>;
  readonly onSelect: (sha: string, compare: boolean) => void;
  readonly isLoadingFirstPage: boolean;
  readonly isFetchingNextPage: boolean;
  readonly error: string | null;
  readonly nextPageError: string | null;
  readonly truncated: boolean;
  readonly hasNextPage: boolean;
  readonly onLoadNext: () => void;
  readonly onRetryNextPage: () => void;
  readonly onRefresh: () => void;
}

export function CommitGraphList({
  listRef,
  commits,
  selectedSha,
  headSha,
  comparisonBaseSha,
  matches,
  onSelect,
  onOpenMenu,
  isLoadingFirstPage,
  isFetchingNextPage,
  error,
  nextPageError,
  truncated,
  hasNextPage,
  onLoadNext,
  onRetryNextPage,
  onRefresh,
}: CommitGraphListProps) {
  const rows = layoutCommitGraph(commits);
  const maxLanes = rows.reduce((max, row) => Math.max(max, row.laneCount), 1);
  const laneSpacing = Math.max(
    MIN_LANE_WIDTH,
    Math.min(LANE_WIDTH, Math.floor(MAX_GRAPH_WIDTH / maxLanes)),
  );
  const graphWidth = Math.max(48, Math.min(MAX_GRAPH_WIDTH, maxLanes * laneSpacing));
  const matchingRows = new Set(matches);

  if (error !== null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-4 text-center">
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
        <Button variant="outline" size="sm" onClick={onRefresh}>
          <T>Retry</T>
        </Button>
      </div>
    );
  }

  if (isLoadingFirstPage) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-4">
        <Spinner size="md" tone="muted" />
      </div>
    );
  }

  if (commits.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
        <T>No commits to show.</T>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        aria-hidden="true"
        className="flex shrink-0 items-center gap-2 border-b border-border/60 bg-muted/25 px-2.5 py-1.5 text-2xs font-medium tracking-wide text-muted-foreground/85 uppercase"
      >
        <span className="shrink-0 truncate" style={{ width: graphWidth }}>
          <T>Graph</T>
        </span>
        <span className="min-w-0 flex-1 truncate">
          <T>Commit message</T>
        </span>
        <span className="hidden w-24 shrink-0 @min-[36rem]:block">
          <T>Author</T>
        </span>
        <span className="hidden w-28 shrink-0 text-right @min-[56rem]:block">
          <T>Committed</T>
        </span>
        <span className="w-16 shrink-0 text-right">SHA</span>
      </div>
      <LegendList<VcsCommitGraphCommit>
        ref={listRef}
        data={commits}
        keyExtractor={(commit) => commit.sha}
        estimatedItemSize={ROW_HEIGHT}
        extraData={{
          selectedSha,
          headSha,
          comparisonBaseSha,
          graphWidth,
          laneSpacing,
          matches,
        }}
        onEndReached={() => {
          if (hasNextPage && !isFetchingNextPage && nextPageError === null) {
            onLoadNext();
          }
        }}
        onEndReachedThreshold={0.5}
        renderItem={({ item, index }) => {
          const row = rows[index];
          return row ? (
            <CommitGraphRow
              commit={item}
              row={row}
              head={item.sha === headSha}
              selected={item.sha === selectedSha}
              comparisonBase={item.sha === comparisonBaseSha}
              match={matchingRows.has(index)}
              graphWidth={graphWidth}
              laneSpacing={laneSpacing}
              onOpenMenu={onOpenMenu}
              onSelect={onSelect}
            />
          ) : null;
        }}
        className="min-h-0 flex-1 overscroll-contain"
      />
      {nextPageError !== null ? (
        <div className="flex items-center justify-between gap-2 border-t border-border/60 px-3 py-2">
          <p className="text-sm text-destructive" role="alert">
            {nextPageError}
          </p>
          <Button variant="outline" size="sm" onClick={onRetryNextPage}>
            <T>Retry</T>
          </Button>
        </div>
      ) : null}
      {truncated ? (
        <p className="border-t border-border/60 px-3 py-2 text-xs text-muted-foreground">
          <T>Some commit graph data exceeded the server output limit.</T>
        </p>
      ) : null}
    </div>
  );
}
