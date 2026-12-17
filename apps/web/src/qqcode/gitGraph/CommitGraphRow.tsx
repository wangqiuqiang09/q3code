/* oxlint-disable react/no-array-index-key -- Lanes have no identity besides position. */
import type { VcsCommitGraphCommit } from "@t3tools/contracts";
import { useMessages } from "gt-react";
import { GitBranchIcon, GlobeIcon, TagIcon } from "lucide-react";

import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { cn } from "~/lib/utils";

import { formatRelativeTimeLabel } from "../../timestampFormat";
import type { CommitGraphRow as CommitGraphRowData } from "./commitGraphLayout";

export const ROW_HEIGHT = 32;
export const LANE_WIDTH = 16;
export const MIN_LANE_WIDTH = 8;
export const MAX_GRAPH_WIDTH = 160;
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

const laneX = (lane: number, laneSpacing: number): number => lane * laneSpacing + laneSpacing / 2;

export function CommitGraphRow({
  commit,
  row,
  selected,
  head,
  comparisonBase,
  match,
  graphWidth,
  laneSpacing,
  onOpenMenu,
  onSelect,
}: {
  commit: VcsCommitGraphCommit;
  row: CommitGraphRowData;
  selected: boolean;
  head: boolean;
  comparisonBase: boolean;
  match: boolean;
  graphWidth: number;
  laneSpacing: number;
  onOpenMenu: (sha: string, x: number, y: number, source: "mouse" | "keyboard") => Promise<void>;
  onSelect: (sha: string, compare: boolean) => void;
}) {
  const messages = useMessages();
  const xl = laneX(row.lane, laneSpacing);
  const dotRadius = laneSpacing < 12 ? 3 : 4;
  const headRadius = laneSpacing < 12 ? 5 : 6;
  const shortSha = commit.sha.slice(0, 7);
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        "flex w-full shrink-0 items-center gap-2 px-2.5 text-left transition-colors outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        selected && "bg-accent ring-1 ring-inset ring-foreground/12",
        comparisonBase && "bg-primary/12 ring-1 ring-inset ring-primary/25",
        match && !selected && !comparisonBase && "bg-primary/6",
      )}
      style={{ height: ROW_HEIGHT }}
      onClick={(event) => onSelect(commit.sha, event.ctrlKey || event.metaKey)}
      onContextMenu={(event) => {
        event.preventDefault();
        if (event.button !== 0 || event.clientX !== 0 || event.clientY !== 0) {
          void onOpenMenu(commit.sha, event.clientX, event.clientY, "mouse");
        } else {
          const { left, bottom } = event.currentTarget.getBoundingClientRect();
          void onOpenMenu(commit.sha, left, bottom, "keyboard");
        }
      }}
    >
      <svg
        aria-hidden="true"
        className="shrink-0"
        width={graphWidth}
        height={ROW_HEIGHT}
        viewBox={`0 0 ${graphWidth} ${ROW_HEIGHT}`}
        fill="none"
      >
        {row.above.map((visible, index) =>
          visible ? (
            <line
              key={`above-${index}`}
              x1={laneX(index, laneSpacing)}
              y1={0}
              x2={laneX(index, laneSpacing)}
              y2={16}
              stroke={laneColor(index)}
              strokeWidth={2}
              strokeLinecap="round"
            />
          ) : null,
        )}
        {row.below.map((visible, index) =>
          visible ? (
            <line
              key={`below-${index}`}
              x1={laneX(index, laneSpacing)}
              y1={16}
              x2={laneX(index, laneSpacing)}
              y2={ROW_HEIGHT}
              stroke={laneColor(index)}
              strokeWidth={2}
              strokeLinecap="round"
            />
          ) : null,
        )}
        {row.joins.map((lane) => (
          <path
            key={`join-${lane}`}
            d={`M ${laneX(lane, laneSpacing)} 0 C ${laneX(lane, laneSpacing)} 8, ${xl} 8, ${xl} 16`}
            stroke={laneColor(lane)}
            strokeWidth={2}
            strokeLinecap="round"
          />
        ))}
        {row.forks.map((lane) => (
          <path
            key={`fork-${lane}`}
            d={`M ${xl} 16 C ${xl} 24, ${laneX(lane, laneSpacing)} 24, ${laneX(lane, laneSpacing)} ${ROW_HEIGHT}`}
            stroke={laneColor(lane)}
            strokeWidth={2}
            strokeLinecap="round"
          />
        ))}
        {head ? (
          <circle cx={xl} cy={16} r={headRadius} stroke={laneColor(row.lane)} strokeWidth={1.75} />
        ) : null}
        <circle
          cx={xl}
          cy={16}
          r={dotRadius}
          fill={laneColor(row.lane)}
          stroke="var(--background)"
          strokeWidth={1.5}
        />
      </svg>
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        {head ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/15 px-1.5 py-0.5 font-mono text-3xs font-semibold leading-none text-success ring-1 ring-inset ring-success/25">
            <span className="size-1.5 rounded-full bg-success" />
            HEAD
          </span>
        ) : null}
        <SharedTooltipTrigger
          label={commit.subject}
          render={<span className="min-w-14 flex-1 truncate text-xs font-medium text-foreground" />}
        >
          {commit.subject}
        </SharedTooltipTrigger>
        {commit.refs.slice(0, 3).map((ref) => (
          <span
            key={`${ref.kind}:${ref.name}`}
            className={cn(
              "inline-flex max-w-24 shrink-0 items-center gap-1 truncate rounded px-1.5 py-0.5 text-3xs font-medium leading-none",
              ref.kind === "local"
                ? "bg-primary/12 text-foreground ring-1 ring-inset ring-primary/20"
                : ref.kind === "tag"
                  ? "bg-warning/12 text-warning ring-1 ring-inset ring-warning/25"
                  : "bg-muted/70 text-muted-foreground ring-1 ring-inset ring-border/70",
            )}
          >
            {ref.kind === "local" ? (
              <GitBranchIcon className="size-2.5 shrink-0 text-primary" />
            ) : ref.kind === "tag" ? (
              <TagIcon className="size-2.5 shrink-0" />
            ) : (
              <GlobeIcon className="size-2.5 shrink-0 opacity-70" />
            )}
            <SharedTooltipTrigger label={ref.name} render={<span className="truncate" />}>
              {ref.name}
            </SharedTooltipTrigger>
          </span>
        ))}
        {commit.refs.length > 3 ? (
          <span className="shrink-0 text-3xs text-muted-foreground">+{commit.refs.length - 3}</span>
        ) : null}
      </div>
      <span className="hidden w-24 shrink-0 truncate text-xs text-muted-foreground @min-[36rem]:block">
        {commit.authorName}
      </span>
      <time
        dateTime={commit.committedAt}
        className="hidden w-28 shrink-0 truncate text-right text-xs tabular-nums text-muted-foreground @min-[56rem]:block"
      >
        {formatRelativeTimeLabel(commit.committedAt, undefined, messages)}
      </time>
      <span className="w-16 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
        {shortSha}
      </span>
    </button>
  );
}
