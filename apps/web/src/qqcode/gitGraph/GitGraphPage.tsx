import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import type { LegendListRef } from "@legendapp/list/react";

import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { useNativeTitlebarHeight } from "../../lib/windowControlsOverlay";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { reviewEnvironment } from "../../state/review";
import { useProjects } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { useCommitGraphPages } from "./commitGraphPages";
import { vcsEnvironment } from "../../state/vcs";
import { CommitDetailPanel } from "./CommitDetailPanel";
import { CreateCommitRef } from "./CreateCommitRef";
import { CommitGraphList } from "./CommitGraphList";
import { GitGraphScopePicker, type HistoryScope } from "./GitGraphScopePicker";
import { GraphRepositoryActions } from "./GraphRepositoryActions";
import { GitGraphToolbar } from "./GitGraphToolbar";
import { gitGraphProjectKey } from "./gitGraphSearch";

export function GitGraphPage() {
  const { environments } = useEnvironments();
  const projects = useProjects();
  const search = useSearch({ from: "/_chat/git-graph" });
  const navigate = useNavigate({ from: "/git-graph" });
  const capableEnvironmentIds = new Set(
    environments
      .filter((environment) => environment.serverConfig !== null)
      .map((environment) => environment.environmentId),
  );
  const availableProjects = projects.filter(
    (project) => project.isScratch !== true && capableEnvironmentIds.has(project.environmentId),
  );
  const selectedProject =
    availableProjects.find((project) => gitGraphProjectKey(project) === search.project) ??
    availableProjects[0] ??
    null;

  if (selectedProject === null) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
        <T>No projects to show.</T>
      </div>
    );
  }

  const selectedProjectKey = gitGraphProjectKey(selectedProject);
  return (
    <GitGraphProjectView
      key={selectedProjectKey}
      project={selectedProject}
      projects={availableProjects}
      selectedProjectKey={selectedProjectKey}
      onSelectProject={(key) => void navigate({ search: { project: key } })}
    />
  );
}

function GitGraphProjectView({
  project,
  projects,
  selectedProjectKey,
  onSelectProject,
}: {
  readonly project: EnvironmentProject;
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly selectedProjectKey: string;
  readonly onSelectProject: (key: string) => void;
}) {
  const gt = useGT();
  const titlebarHeight = useNativeTitlebarHeight();
  const listRef = useRef<LegendListRef | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const [scope, setScope] = useState<HistoryScope>("all");
  const [includeRemote, setIncludeRemote] = useState(true);
  const [selectedSha, setSelectedSha] = useState<string | null>(null);
  const [comparisonBaseSha, setComparisonBaseSha] = useState<string | null>(null);
  const [choosingComparison, setChoosingComparison] = useState(false);
  const [workingTree, setWorkingTree] = useState(false);
  const [workingTreeBaseSha, setWorkingTreeBaseSha] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const environmentId = project.environmentId;
  const cwd = project.workspaceRoot;
  const statusQuery = useEnvironmentQuery(vcsEnvironment.status({ environmentId, input: { cwd } }));
  const status = statusQuery.data?.isRepo ? statusQuery.data : null;
  const hasWorkingTreeChanges = status?.hasWorkingTreeChanges === true;
  const showWorkingTree = workingTree && (hasWorkingTreeChanges || workingTreeBaseSha !== null);
  const isStatusLoading =
    statusQuery.isPending && statusQuery.data === null && statusQuery.error === null;
  const commitGraph = useCommitGraphPages({
    environmentId,
    cwd,
    refName: status === null ? null : (status.refName ?? "HEAD"),
    scope:
      scope === "all"
        ? { kind: "all", includeRemote }
        : { kind: "refs", refs: scope === "current" ? ["HEAD"] : scope },
  });
  const selectedCommit =
    commitGraph.commits.find((commit) => commit.sha === selectedSha) ??
    commitGraph.commits[0] ??
    null;
  const comparisonBase =
    selectedCommit?.sha === selectedSha &&
    comparisonBaseSha !== selectedSha &&
    commitGraph.commits.some((commit) => commit.sha === comparisonBaseSha)
      ? comparisonBaseSha
      : null;
  const pendingStatusRefresh = useRef<number | null>(null);
  const refreshResolvedGraph = useEffectEvent(() => commitGraph.refresh());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- waits for refreshed worktree status before refreshing history
  useEffect(() => {
    if (pendingStatusRefresh.current === null) return;
    if (statusQuery.dataUpdatedAt === pendingStatusRefresh.current) return;
    pendingStatusRefresh.current = null;
    refreshResolvedGraph();
  }, [statusQuery.dataUpdatedAt]);
  const handleRefresh = () => {
    pendingStatusRefresh.current = statusQuery.dataUpdatedAt;
    commitGraph.refresh();
    statusQuery.refresh();
    if (showWorkingTree) {
      const preview = {
        environmentId,
        input: {
          cwd,
          sourceKind: "working-tree" as const,
          metadataOnly: true,
          ...(workingTreeBaseSha ? { workingTreeBaseSha } : {}),
        },
      };
      reviewEnvironment.markDiffPreviewUserRefresh(appAtomRegistry, preview);
      appAtomRegistry.refresh(reviewEnvironment.diffPreview(preview));
    }
  };
  const clearComparison = () => {
    setComparisonBaseSha(null);
    setChoosingComparison(false);
  };
  const selectCommit = (sha: string, compare: boolean) => {
    setWorkingTree(false);
    setChoosingComparison(false);
    if ((compare || choosingComparison) && selectedCommit) {
      if (selectedCommit.sha !== sha) {
        setSelectedSha(selectedCommit.sha);
        setComparisonBaseSha(sha);
      }
      return;
    }
    setComparisonBaseSha(null);
    setSelectedSha(sha);
  };
  const jumpToIndex = (index: number) => {
    const commit = commitGraph.commits[index];
    if (!commit) return;
    setWorkingTree(false);
    clearComparison();
    setSelectedSha(commit.sha);
    void listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0.5 });
  };
  const needle = query.trim().toLowerCase();
  const matches = needle
    ? commitGraph.commits.flatMap((commit, index) =>
        [
          commit.subject,
          commit.body,
          commit.authorName,
          commit.authorEmail,
          commit.sha,
          commit.committedAt,
          ...commit.refs.map((ref) => ref.name),
        ].some((value) => value.toLowerCase().includes(needle))
          ? [index]
          : [],
      )
    : [];
  const selectedIndex = commitGraph.commits.findIndex(
    (commit) => commit.sha === selectedCommit?.sha,
  );
  const headIndex = commitGraph.commits.findIndex((commit) => commit.sha === status?.headSha);
  const matchPosition = matches.indexOf(selectedIndex);
  const findMatch = (step: 1 | -1) => {
    if (matches.length === 0) return;
    const position =
      matchPosition === -1
        ? step === 1
          ? 0
          : matches.length - 1
        : (matchPosition + step + matches.length) % matches.length;
    const index = matches[position];
    if (index !== undefined) jumpToIndex(index);
  };
  const selectScope = (next: HistoryScope) => {
    setScope(next);
    setSelectedSha(null);
    setWorkingTree(false);
    clearComparison();
    void listRef.current?.scrollToOffset({ offset: 0, animated: false });
  };

  return (
    <section
      aria-label={gt`Git graph`}
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          event.shiftKey ||
          event.altKey ||
          (!event.ctrlKey && !event.metaKey)
        )
          return;
        switch (event.key.toLowerCase()) {
          case "f":
            event.preventDefault();
            findInputRef.current?.select();
            findInputRef.current?.focus();
            break;
          case "h":
            if (headIndex < 0) break;
            event.preventDefault();
            jumpToIndex(headIndex);
            break;
          case "r":
            event.preventDefault();
            handleRefresh();
            break;
        }
      }}
    >
      <div
        aria-hidden="true"
        className="shrink-0 bg-background [-webkit-app-region:drag]"
        style={{ height: titlebarHeight }}
      />
      <GitGraphToolbar
        projects={projects}
        selectedProjectKey={selectedProjectKey}
        onSelectProject={onSelectProject}
        environmentId={environmentId}
        cwd={cwd}
        refName={status?.refName ?? null}
        onSwitchRef={handleRefresh}
        onRefresh={handleRefresh}
        isRefreshing={commitGraph.isPending}
        supportsFetch={commitGraph.scopeApplied}
      >
        <GitGraphScopePicker
          environmentId={environmentId}
          cwd={cwd}
          scope={scope}
          onScopeChange={selectScope}
          includeRemote={includeRemote}
          onIncludeRemoteChange={setIncludeRemote}
        />
        {status !== null ? (
          <GraphRepositoryActions
            environmentId={environmentId}
            cwd={cwd}
            commit={selectedCommit}
            headSha={status.headSha}
            branch={status.refName}
            onSettled={handleRefresh}
          />
        ) : null}
        {headIndex >= 0 ? (
          <Button size="sm" variant="ghost" onClick={() => jumpToIndex(headIndex)}>
            <T>Go to HEAD</T>
          </Button>
        ) : null}
      </GitGraphToolbar>
      {scope !== "current" && commitGraph.scopeUnsupported ? (
        <p role="status" className="border-b px-3 py-1 text-xs text-muted-foreground">
          <T>This server only supports current branch history.</T>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 px-3 py-1.5">
        <div className="w-52 max-w-full">
          <Input
            ref={findInputRef}
            size="sm"
            type="search"
            placeholder={gt`Find in loaded commits`}
            aria-label={gt`Find in loaded commits`}
            value={query}
            onValueChange={setQuery}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                findMatch(event.shiftKey ? -1 : 1);
              }
            }}
          />
        </div>
        {needle ? (
          <>
            <span role="status" className="text-xs tabular-nums text-muted-foreground">
              {matches.length === 0
                ? gt`No loaded matches`
                : `${matchPosition + 1}/${matches.length}`}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={matches.length === 0}
              onClick={() => findMatch(-1)}
            >
              <T>Previous match</T>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={matches.length === 0}
              onClick={() => findMatch(1)}
            >
              <T>Next match</T>
            </Button>
            {commitGraph.nextCursor !== null ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={commitGraph.isFetchingNextPage}
                onClick={
                  commitGraph.nextPageError === null
                    ? commitGraph.loadNext
                    : commitGraph.retryNextPage
                }
              >
                <T>Load older commits</T>
              </Button>
            ) : null}
          </>
        ) : null}
      </div>
      {hasWorkingTreeChanges ? (
        <button
          type="button"
          aria-pressed={showWorkingTree}
          className="shrink-0 border-b border-border/60 px-3 py-1.5 text-left text-xs font-medium hover:bg-accent/60 aria-pressed:bg-accent"
          onClick={() => {
            clearComparison();
            setWorkingTreeBaseSha(null);
            setWorkingTree(true);
          }}
        >
          <T>Uncommitted changes</T>
        </button>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-20 basis-[44%] flex-col border-b border-border/60">
          <CommitGraphList
            listRef={listRef}
            commits={commitGraph.commits}
            selectedSha={showWorkingTree ? null : (selectedCommit?.sha ?? null)}
            headSha={status?.headSha ?? null}
            comparisonBaseSha={comparisonBase}
            matches={matches}
            onSelect={selectCommit}
            isLoadingFirstPage={commitGraph.isLoadingFirstPage || isStatusLoading}
            isFetchingNextPage={commitGraph.isFetchingNextPage}
            error={statusQuery.error ?? commitGraph.error}
            nextPageError={commitGraph.nextPageError}
            truncated={commitGraph.truncated}
            hasNextPage={commitGraph.nextCursor !== null}
            onLoadNext={commitGraph.loadNext}
            onRetryNextPage={commitGraph.retryNextPage}
            onRefresh={handleRefresh}
          />
        </div>
        {!showWorkingTree && selectedCommit !== null ? (
          <div className="flex flex-wrap items-center gap-1 border-b border-border/60 px-3 py-1">
            {comparisonBase ? (
              <>
                <span className="mr-2 font-mono text-xs">
                  {comparisonBase.slice(0, 7)} → {selectedCommit.sha.slice(0, 7)}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setSelectedSha(comparisonBase);
                    setComparisonBaseSha(selectedCommit.sha);
                  }}
                >
                  <T>Swap commits</T>
                </Button>
                <Button size="sm" variant="ghost" onClick={clearComparison}>
                  <T>Clear comparison</T>
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                aria-pressed={choosingComparison}
                disabled={commitGraph.commits.length < 2}
                onClick={() => setChoosingComparison(!choosingComparison)}
              >
                {choosingComparison
                  ? gt`Choose the base commit (click to cancel)`
                  : gt`Compare with another commit`}
              </Button>
            )}
            {comparisonBase === null && !choosingComparison ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setWorkingTreeBaseSha(selectedCommit.sha);
                  setWorkingTree(true);
                }}
              >
                <T>Compare working tree with this commit</T>
              </Button>
            ) : null}
            {commitGraph.scopeApplied && comparisonBase === null && !choosingComparison ? (
              <CreateCommitRef
                key={selectedCommit.sha}
                environmentId={environmentId}
                cwd={cwd}
                sha={selectedCommit.sha}
                onSuccess={handleRefresh}
              />
            ) : null}
          </div>
        ) : null}
        {showWorkingTree && workingTreeBaseSha !== null ? (
          <div className="flex items-center gap-2 border-b px-3 py-1 text-xs">
            <T>Working tree compared with</T>
            <span className="font-mono">{workingTreeBaseSha.slice(0, 7)}</span>
            <Button size="sm" variant="ghost" onClick={() => setWorkingTree(false)}>
              <T>Clear comparison</T>
            </Button>
          </div>
        ) : null}
        <CommitDetailPanel
          key={
            showWorkingTree
              ? `working-tree:${workingTreeBaseSha ?? ""}`
              : `${selectedCommit?.sha ?? "none"}:${comparisonBase ?? ""}`
          }
          environmentId={environmentId}
          cwd={cwd}
          commit={showWorkingTree ? null : selectedCommit}
          workingTree={showWorkingTree}
          workingTreeBaseSha={showWorkingTree ? workingTreeBaseSha : null}
          comparisonBaseSha={comparisonBase}
          onSelectParent={(sha) =>
            jumpToIndex(commitGraph.commits.findIndex((commit) => commit.sha === sha))
          }
          loadedShas={new Set(commitGraph.commits.map((commit) => commit.sha))}
        />
      </div>
    </section>
  );
}
