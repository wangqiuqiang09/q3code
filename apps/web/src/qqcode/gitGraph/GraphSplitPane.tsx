import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useRef, useState, type ReactNode } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";

const MinHeight = 24;
const MaxHeight = 76;
const SplitPercent = Schema.Number.check(
  Schema.isGreaterThanOrEqualTo(MinHeight),
  Schema.isLessThanOrEqualTo(MaxHeight),
);

export function GraphSplitPane({
  history,
  details,
  showDetails,
}: {
  history: ReactNode;
  details: ReactNode;
  showDetails: boolean;
}) {
  const gt = useGT();
  const pane = useRef<HTMLDivElement>(null);
  const [percent, setPercent] = useLocalStorage("qqcode:git-graph:split", 54, SplitPercent);
  const [dragPercent, setDragPercent] = useState<number | null>(null);
  const shownPercent = dragPercent ?? percent;
  const bounded = (next: number) => Math.min(MaxHeight, Math.max(MinHeight, next));
  const percentForPointer = (y: number) => {
    const bounds = pane.current?.getBoundingClientRect();
    return bounds && bounds.height > 0
      ? bounded(Math.round(((y - bounds.top) / bounds.height) * 100))
      : null;
  };

  return (
    <div ref={pane} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div
        className="flex min-h-0 min-w-0 flex-col"
        style={
          showDetails
            ? { flex: `0 0 ${shownPercent}%`, maxHeight: "max(24%, calc(100% - 10rem))" }
            : { flex: 1 }
        }
      >
        {history}
      </div>
      {showDetails ? (
        <>
          <div
            role="separator"
            aria-label={gt`Resize commit history`}
            aria-orientation="horizontal"
            aria-valuemin={MinHeight}
            aria-valuemax={MaxHeight}
            aria-valuenow={shownPercent}
            tabIndex={0}
            className="group flex h-1.5 shrink-0 touch-none cursor-row-resize items-center justify-center border-y border-border/60 bg-muted/40 transition-colors outline-none hover:bg-accent focus-visible:bg-accent"
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              event.preventDefault();
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
              setDragPercent(percentForPointer(event.clientY));
            }}
            onPointerUp={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
              const next = percentForPointer(event.clientY);
              if (next !== null) setPercent(next);
              setDragPercent(null);
            }}
            onLostPointerCapture={() => setDragPercent(null)}
            onKeyDown={(event) => {
              const next =
                event.key === "ArrowUp"
                  ? percent - 4
                  : event.key === "ArrowDown"
                    ? percent + 4
                    : event.key === "Home"
                      ? MinHeight
                      : event.key === "End"
                        ? MaxHeight
                        : null;
              if (next === null) return;
              event.preventDefault();
              setPercent(bounded(next));
            }}
          >
            <span className="h-0.5 w-10 rounded-full bg-border/80 transition-colors group-hover:bg-muted-foreground/70 group-focus-visible:bg-muted-foreground/70" />
          </div>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{details}</div>
        </>
      ) : null}
    </div>
  );
}
