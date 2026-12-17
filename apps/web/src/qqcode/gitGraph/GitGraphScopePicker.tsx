import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "../../components/ui/popover";
import { usePaginatedBranches } from "../../state/queries";

export type HistoryScope = "all" | "current" | ReadonlyArray<string>;

export function GitGraphScopePicker({
  environmentId,
  cwd,
  scope,
  onScopeChange,
  includeRemote,
  onIncludeRemoteChange,
}: {
  environmentId: EnvironmentId;
  cwd: string;
  scope: HistoryScope;
  onScopeChange: (scope: HistoryScope) => void;
  includeRemote: boolean;
  onIncludeRemoteChange: (include: boolean) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const branches = usePaginatedBranches({ environmentId, cwd: open ? cwd : null, query });
  const selected = typeof scope === "string" ? [] : scope;
  const toggleRef = (ref: string) => {
    const next = selected.includes(ref)
      ? selected.filter((item) => item !== ref)
      : [...selected, ref].sort();
    onScopeChange(next.length === 0 ? "all" : next);
  };
  const changeScope = (next: "all" | "current") => {
    onScopeChange(next);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="outline" size="sm" />}
        aria-label={gt`History scope`}
      >
        {scope === "all"
          ? gt`All branches`
          : scope === "current"
            ? gt`Current branch history`
            : gt`Selected branches (${{ count: scope.length }})`}
      </PopoverTrigger>
      <PopoverPopup align="start" width="md" padding="compact">
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1">
            <Button
              size="sm"
              variant={scope === "all" ? "secondary" : "ghost"}
              onClick={() => changeScope("all")}
            >
              <T>All branches</T>
            </Button>
            <Button
              size="sm"
              variant={scope === "current" ? "secondary" : "ghost"}
              onClick={() => changeScope("current")}
            >
              <T>Current branch history</T>
            </Button>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={includeRemote}
              onChange={(event) => onIncludeRemoteChange(event.currentTarget.checked)}
            />
            <T>Include remote branches in all histories</T>
          </label>
          <Input
            size="sm"
            type="search"
            aria-label={gt`Find branches`}
            placeholder={gt`Find branches`}
            value={query}
            onValueChange={setQuery}
          />
          <div className="max-h-48 overflow-auto">
            {branches.refs.map((ref) => {
              const key = ref.isRemote ? `refs/remotes/${ref.name}` : `refs/heads/${ref.name}`;
              const checked = selected.includes(key);
              return (
                <label key={key} className="flex items-center gap-2 px-1 py-1 text-xs">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && selected.length >= 32}
                    onChange={() => toggleRef(key)}
                  />
                  <span className="truncate">{ref.name}</span>
                </label>
              );
            })}
          </div>
          {branches.error !== null ? (
            <p role="alert" className="text-xs text-destructive">
              {branches.error}
            </p>
          ) : null}
          {branches.data?.nextCursor != null ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={branches.isPending}
              onClick={branches.loadNext}
            >
              <T>Load more refs</T>
            </Button>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
