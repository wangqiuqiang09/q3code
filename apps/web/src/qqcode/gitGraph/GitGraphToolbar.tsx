import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthSourceControlWriteScope, type EnvironmentId } from "@t3tools/contracts";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { T, useGT, useMessages, part, plural } from "gt-react";
import { ChevronDownIcon, DownloadIcon, GitBranchIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useEnvironmentScope } from "../../state/session";
import { usePaginatedBranches } from "../../state/queries";
import { useAtomCommand } from "../../state/use-atom-command";
import { vcsEnvironment } from "../../state/vcs";
import { BranchPicker } from "../../components/BranchPicker";
import { toBranchActionErrorMessage } from "../../components/BranchToolbar.logic";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog";
import { Button } from "../../components/ui/button";
import { ComboboxItem, ComboboxTrigger } from "../../components/ui/combobox";
import { MiddleTruncate } from "../../components/ui/middle-truncate";
import { RefreshIcon } from "../../components/ui/refresh-icon";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { Spinner } from "../../components/ui/spinner";
import { stackedThreadToast, toastManager } from "../../components/ui/toast";
import { fetchGraphRemotes } from "./fetchGraphRemotes";
import { gitGraphProjectKey } from "./gitGraphSearch";

interface GitGraphToolbarProps {
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly selectedProjectKey: string | null;
  readonly onSelectProject: (key: string) => void;
  readonly environmentId: EnvironmentId | null;
  readonly cwd: string | null;
  readonly refName: string | null;
  readonly onSwitchRef: () => void;
  readonly children: ReactNode;
  readonly onRefresh: () => void;
  readonly isRefreshing: boolean;
  readonly supportsFetch: boolean;
}

export function GitGraphToolbar({
  projects,
  selectedProjectKey,
  onSelectProject,
  environmentId,
  cwd,
  refName,
  onSwitchRef,
  children,
  onRefresh,
  isRefreshing,
  supportsFetch,
}: GitGraphToolbarProps) {
  const gt = useGT();
  const canWrite = useEnvironmentScope(environmentId, AuthSourceControlWriteScope);
  const messages = useMessages();
  const switchRef = useAtomCommand(vcsEnvironment.switchRef, { reportFailure: false });
  const fetchRemotes = useAtomCommand(fetchGraphRemotes, { reportFailure: false });
  const [isFetching, setIsFetching] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pendingRef, setPendingRef] = useState<string | null>(null);
  const [isSwitchingRef, setIsSwitchingRef] = useState(false);
  const branchRefState = usePaginatedBranches(
    { environmentId, cwd, query, refKind: "local" },
    messages,
  );
  const selectedProject =
    projects.find((project) => gitGraphProjectKey(project) === selectedProjectKey) ?? null;
  const localRefs = branchRefState.refs.filter((ref) => ref.isRemote !== true);
  const items = localRefs.map((ref) => ref.name);
  const normalizedQuery = query.trim().toLowerCase();
  const filteredItems =
    normalizedQuery.length === 0
      ? items
      : items.filter((name) => name.toLowerCase().includes(normalizedQuery));
  const hasNextPage =
    branchRefState.data?.nextCursor !== null && branchRefState.data?.nextCursor !== undefined;
  const totalBranchCount = branchRefState.data?.totalCount ?? 0;
  const statusText = branchRefState.isLoadingFirstPage
    ? gt`Loading refs...`
    : branchRefState.isFetchingNextPage
      ? gt`Loading more refs...`
      : hasNextPage
        ? gt`${plural(
            { total: totalBranchCount },
            {
              one: part`Showing ${{ shown: items.length }} of ${{ total: totalBranchCount }} refs`,
              other: part`Showing ${{ shown: items.length }} of ${{ total: totalBranchCount }} refs`,
            },
          )}`
        : null;

  const handleFetch = async () => {
    if (environmentId === null || cwd === null || !canWrite || isFetching) return;
    setIsFetching(true);
    const result = await fetchRemotes({ environmentId, input: { cwd } });
    setIsFetching(false);
    branchRefState.refresh();
    onRefresh();
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Failed to fetch remotes.`,
          description: toBranchActionErrorMessage(squashAtomCommandFailure(result), messages),
        }),
      );
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) setQuery("");
  };

  const handleSelectItem = (name: string) => {
    handleOpenChange(false);
    if (name !== refName) {
      setPendingRef(name);
    }
  };

  const handleConfirmSwitch = async () => {
    if (pendingRef === null || environmentId === null || cwd === null || isSwitchingRef) {
      return;
    }
    const targetRef = pendingRef;
    setIsSwitchingRef(true);
    const result = await switchRef({
      environmentId,
      input: { cwd, refName: targetRef },
    });
    setIsSwitchingRef(false);
    if (result._tag === "Success") {
      setPendingRef(null);
      onSwitchRef();
      branchRefState.refresh();
      return;
    }
    if (!isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Failed to switch ref.`,
          description: toBranchActionErrorMessage(squashAtomCommandFailure(result), messages),
        }),
      );
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-3 py-2">
        <Select
          value={selectedProjectKey}
          onValueChange={(value) => {
            if (value !== null) onSelectProject(value);
          }}
        >
          <SelectTrigger size="sm" className="w-auto max-w-64" aria-label={gt`Project`}>
            <SelectValue>{selectedProject?.title ?? ""}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="start" alignItemWithTrigger={false}>
            {projects.map((project) => {
              const key = gitGraphProjectKey(project);
              return (
                <SelectItem key={key} value={key}>
                  {project.title}
                </SelectItem>
              );
            })}
          </SelectPopup>
        </Select>
        <BranchPicker
          items={items}
          filteredItems={filteredItems}
          value={refName}
          query={query}
          onQueryChange={setQuery}
          open={open}
          onOpenChange={handleOpenChange}
          onSelectItem={handleSelectItem}
          hasNextPage={hasNextPage}
          isFetchingNextPage={branchRefState.isFetchingNextPage}
          onLoadNext={branchRefState.loadNext}
          statusText={statusText}
          isLoadingRefs={branchRefState.isLoadingFirstPage}
          popupProps={{ align: "start", side: "bottom", className: "w-72" }}
          renderItem={(name, index) => (
            <ComboboxItem
              key={name}
              index={index}
              value={name}
              hideIndicator
              onClick={() => handleSelectItem(name)}
            >
              <div className="flex w-full min-w-0 items-center justify-between gap-2">
                <MiddleTruncate value={name} className="flex-1" />
                {name === refName ? (
                  <span className="shrink-0 text-3xs text-muted-foreground/45">
                    {gt({ context: "git ref badge, the checked-out branch" })`current`}
                  </span>
                ) : null}
              </div>
            </ComboboxItem>
          )}
        >
          <ComboboxTrigger
            aria-label={gt`Switch working branch`}
            disabled={cwd === null || !canWrite || isSwitchingRef}
            render={<Button variant="outline" size="sm" />}
            className="min-w-0 max-w-72"
          >
            <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <MiddleTruncate value={refName ?? gt`No current branch`} className="flex-1 text-left" />
            <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
          </ComboboxTrigger>
        </BranchPicker>
        {children}
        <div className="flex-1" />
        {supportsFetch && canWrite ? (
          <Button
            size="sm"
            variant="outline"
            disabled={isFetching}
            onClick={() => void handleFetch()}
          >
            {isFetching ? <Spinner size="sm" /> : <DownloadIcon />}
            <T>Fetch remotes</T>
          </Button>
        ) : null}
        <Button variant="outline" size="icon-sm" aria-label={gt`Refresh`} onClick={onRefresh}>
          <RefreshIcon refreshing={isRefreshing} />
        </Button>
      </div>
      <AlertDialog
        open={pendingRef !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !isSwitchingRef) setPendingRef(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingRef === null ? null : gt`Switch to ${{ branch: pendingRef }}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>The files in this checkout will change to match the branch.</T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose
              disabled={isSwitchingRef}
              render={<Button variant="outline" disabled={isSwitchingRef} />}
            >
              <T>Cancel</T>
            </AlertDialogClose>
            <AlertDialogAction disabled={isSwitchingRef} onClick={() => void handleConfirmSwitch()}>
              {isSwitchingRef ? <Spinner size="sm" /> : null}
              <T>Switch branch</T>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
