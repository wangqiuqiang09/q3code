/* oxlint-disable react/no-array-index-key -- Lanes have no identity besides position. */
import type { VcsCommitGraphCommit } from "@t3tools/contracts";
import { useMessages } from "gt-react";

import { cn } from "~/lib/utils";

import { formatRelativeTimeLabel } from "../../timestampFormat";
import type { CommitGraphRow as CommitGraphRowData } from "./commitGraphLayout";

export const ROW_HEIGHT = 32;
export const LANE_WIDTH = 16;
const LANE_COLORS = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#ec4899",
  "#14b8a6",
  "#f97316",
] as const;

const laneColor = (index: number): string =>
  LANE_COLORS[index % LANE_COLORS.length] ?? LANE_COLORS[0];

const laneX = (lane: number): number => lane * LANE_WIDTH + LANE_WIDTH / 2;

export function CommitGraphRow({
  commit,
  row,
  selected,
  head,
  comparisonBase,
  match,
  graphWidth,
  onSelect,
}: {
  commit: VcsCommitGraphCommit;
  row: CommitGraphRowData;
  selected: boolean;
  head: boolean;
  comparisonBase: boolean;
  match: boolean;
  graphWidth: number;
  onSelect: (sha: string, compare: boolean) => void;
}) {
  const messages = useMessages();
  const xl = laneX(row.lane);
  const shortSha = commit.sha.slice(0, 7);
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        "flex w-full shrink-0 items-center gap-2 px-2 text-left outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        selected && "bg-accent ring-1 ring-inset ring-foreground/12",
        comparisonBase && "bg-primary/12 ring-1 ring-inset ring-primary/25",
        match && !selected && !comparisonBase && "bg-primary/6",
      )}
      style={{ height: ROW_HEIGHT }}
      onClick={(event) => onSelect(commit.sha, event.ctrlKey || event.metaKey)}
    >
      <svg
        aria-hidden="true"
        className="shrink-0"
        width={graphWidth}
        height={ROW_HEIGHT}
        fill="none"
      >
        {row.above.map((visible, index) =>
          visible ? (
            <line
              key={`above-${index}`}
              x1={laneX(index)}
              y1={0}
              x2={laneX(index)}
              y2={16}
              stroke={laneColor(index)}
              strokeWidth={2}
            />
          ) : null,
        )}
        {row.below.map((visible, index) =>
          visible ? (
            <line
              key={`below-${index}`}
              x1={laneX(index)}
              y1={16}
              x2={laneX(index)}
              y2={ROW_HEIGHT}
              stroke={laneColor(index)}
              strokeWidth={2}
            />
          ) : null,
        )}
        {row.joins.map((lane) => (
          <path
            key={`join-${lane}`}
            d={`M ${laneX(lane)} 0 C ${laneX(lane)} 8, ${xl} 8, ${xl} 16`}
            stroke={laneColor(lane)}
            strokeWidth={2}
          />
        ))}
        {row.forks.map((lane) => (
          <path
            key={`fork-${lane}`}
            d={`M ${xl} 16 C ${xl} 24, ${laneX(lane)} 24, ${laneX(lane)} ${ROW_HEIGHT}`}
            stroke={laneColor(lane)}
            strokeWidth={2}
          />
        ))}
        {head ? <circle cx={xl} cy={16} r={6} stroke={laneColor(row.lane)} /> : null}
        <circle cx={xl} cy={16} r={4} fill={laneColor(row.lane)} />
      </svg>
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        {head ? (
          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-3xs">HEAD</span>
        ) : null}
        {commit.refs.slice(0, 3).map((ref) => (
          <span
            key={`${ref.kind}:${ref.name}`}
            className={cn(
              "max-w-20 shrink-0 truncate rounded px-1.5 py-0.5 text-3xs leading-none",
              ref.kind === "local"
                ? "bg-primary/15 text-foreground"
                : "border border-border text-muted-foreground",
            )}
          >
            {ref.name}
          </span>
        ))}
        <span className="min-w-20 flex-1 truncate text-xs font-medium text-foreground">
          {commit.subject}
        </span>
      </div>
      <span className="hidden w-24 shrink-0 truncate text-xs text-muted-foreground md:block">
        {commit.authorName}
      </span>
      <time
        dateTime={commit.committedAt}
        className="hidden w-28 shrink-0 truncate text-xs text-muted-foreground lg:block"
      >
        {formatRelativeTimeLabel(commit.committedAt, undefined, messages)}
      </time>
      <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">{shortSha}</span>
    </button>
  );
}
