/* oxlint-disable react/no-array-index-key -- Lanes have no identity besides position. */
import type { VcsCommitGraphCommit } from "@t3tools/contracts";
import { useMessages } from "gt-react";

import { cn } from "~/lib/utils";

import { formatRelativeTimeLabel } from "../../timestampFormat";
import type { CommitGraphRow as CommitGraphRowData } from "./commitGraphLayout";

export const ROW_HEIGHT = 44;
const LANE_WIDTH = 16;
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
  onSelect,
}: {
  commit: VcsCommitGraphCommit;
  row: CommitGraphRowData;
  selected: boolean;
  onSelect: (sha: string) => void;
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
        selected && "bg-accent",
      )}
      style={{ height: ROW_HEIGHT }}
      onClick={() => onSelect(commit.sha)}
    >
      <svg
        aria-hidden="true"
        className="shrink-0"
        width={row.laneCount * LANE_WIDTH}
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
              y2={22}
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
              y1={22}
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
            d={`M ${laneX(lane)} 0 C ${laneX(lane)} 11, ${xl} 11, ${xl} 22`}
            stroke={laneColor(lane)}
            strokeWidth={2}
          />
        ))}
        {row.forks.map((lane) => (
          <path
            key={`fork-${lane}`}
            d={`M ${xl} 22 C ${xl} 33, ${laneX(lane)} 33, ${laneX(lane)} ${ROW_HEIGHT}`}
            stroke={laneColor(lane)}
            strokeWidth={2}
          />
        ))}
        <circle cx={xl} cy={22} r={4} fill={laneColor(row.lane)} />
      </svg>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {commit.subject}
          </span>
          {commit.refs.map((ref) => (
            <span
              key={`${ref.kind}:${ref.name}`}
              className={cn(
                "max-w-32 shrink-0 truncate rounded px-1.5 py-0.5 text-3xs leading-none",
                ref.kind === "local"
                  ? "bg-primary text-primary-foreground"
                  : "border border-border text-muted-foreground",
              )}
            >
              {ref.name}
            </span>
          ))}
        </div>
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span className="truncate">{commit.authorName}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0 font-mono">{shortSha}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">
            {formatRelativeTimeLabel(commit.committedAt, undefined, messages)}
          </span>
        </div>
      </div>
    </button>
  );
}
