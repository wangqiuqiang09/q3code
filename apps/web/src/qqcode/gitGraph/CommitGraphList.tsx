import type { VcsCommitGraphCommit } from "@t3tools/contracts";
import { LegendList } from "@legendapp/list/react";
import { T } from "gt-react";

import { Button } from "../../components/ui/button";
import { Spinner } from "../../components/ui/spinner";
import { layoutCommitGraph } from "./commitGraphLayout";
import { CommitGraphRow, ROW_HEIGHT } from "./CommitGraphRow";

interface CommitGraphListProps {
  readonly commits: ReadonlyArray<VcsCommitGraphCommit>;
  readonly selectedSha: string | null;
  readonly onSelect: (sha: string) => void;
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
  commits,
  selectedSha,
  onSelect,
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
      <LegendList<VcsCommitGraphCommit>
        data={commits}
        keyExtractor={(commit) => commit.sha}
        estimatedItemSize={ROW_HEIGHT}
        extraData={{ selectedSha, onSelect }}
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
              selected={item.sha === selectedSha}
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
          <T>The commit graph was cut short. Refresh to load the rest.</T>
        </p>
      ) : null}
    </div>
  );
}
