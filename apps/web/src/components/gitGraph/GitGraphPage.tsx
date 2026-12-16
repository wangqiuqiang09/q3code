import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { T } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useProjects } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { useCommitGraphPages } from "../../state/commitGraphPages";
import { vcsEnvironment } from "../../state/vcs";
import { CommitDetailPanel } from "./CommitDetailPanel";
import { CommitGraphList } from "./CommitGraphList";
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
  const [refName, setRefName] = useState<string | null>(null);
  const [selectedSha, setSelectedSha] = useState<string | null>(null);
  const environmentId = project.environmentId;
  const cwd = project.workspaceRoot;
  const statusQuery = useEnvironmentQuery(vcsEnvironment.status({ environmentId, input: { cwd } }));
  const statusRefName = statusQuery.data?.isRepo ? statusQuery.data.refName : null;
  const currentRefName = refName ?? statusRefName;
  const isStatusLoading =
    statusQuery.isPending && statusQuery.data === null && statusQuery.error === null;
  const commitGraph = useCommitGraphPages({ environmentId, cwd, refName: currentRefName });
  const selectedCommit =
    commitGraph.commits.find((commit) => commit.sha === selectedSha) ??
    commitGraph.commits[0] ??
    null;
  const pendingStatusRefresh = useRef<number | null>(null);
  const refreshResolvedGraph = useEffectEvent(() => commitGraph.refresh());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes the commit graph for the branch resolved by a manual status refresh
  useEffect(() => {
    if (pendingStatusRefresh.current === null) return;
    if (statusQuery.dataUpdatedAt === pendingStatusRefresh.current) return;
    pendingStatusRefresh.current = null;
    refreshResolvedGraph();
  }, [statusQuery.dataUpdatedAt]);
  const handleRefresh = () => {
    pendingStatusRefresh.current = statusQuery.dataUpdatedAt;
    setRefName(null);
    commitGraph.refresh(statusRefName);
    statusQuery.refresh();
  };

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <GitGraphToolbar
        projects={projects}
        selectedProjectKey={selectedProjectKey}
        onSelectProject={onSelectProject}
        environmentId={environmentId}
        cwd={cwd}
        refName={currentRefName}
        onSelectRef={setRefName}
        onRefresh={handleRefresh}
        isRefreshing={commitGraph.isPending}
      />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-h-0 flex-1 flex-col lg:flex-none lg:w-[44%] lg:min-w-[380px] lg:border-r">
          <CommitGraphList
            commits={commitGraph.commits}
            selectedSha={selectedCommit?.sha ?? null}
            onSelect={setSelectedSha}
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
        <CommitDetailPanel
          key={selectedSha ?? "none"}
          environmentId={environmentId}
          cwd={cwd}
          commit={selectedCommit}
        />
      </div>
    </div>
  );
}
