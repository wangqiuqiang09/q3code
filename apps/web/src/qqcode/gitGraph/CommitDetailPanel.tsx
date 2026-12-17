import type { EnvironmentId, ReviewDiffFileStat, VcsCommitGraphCommit } from "@t3tools/contracts";
import { T, useMessages } from "gt-react";
import { useState } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { useRenderedAppearance } from "~/hooks/useTheme";
import { buildFileDiffEntries, getRenderablePatch, useDiffThemeName } from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";
import { cn } from "~/lib/utils";
import { useFilesystemReadAccess } from "~/state/filesystem";
import { useEnvironmentQuery } from "~/state/query";
import { reviewEnvironment } from "~/state/review";
import { formatDateTimeTimestamp } from "~/timestampFormat";

import { StyledDiffCodeView } from "../../components/diffs/StyledDiffCodeView";
import { Spinner } from "../../components/ui/spinner";

interface CommitDetailPanelProps {
  readonly environmentId: EnvironmentId | null;
  readonly cwd: string | null;
  readonly commit: VcsCommitGraphCommit | null;
}

export function CommitDetailPanel({ environmentId, cwd, commit }: CommitDetailPanelProps) {
  const messages = useMessages();
  const renderedTheme = useRenderedAppearance();
  const diffThemeName = useDiffThemeName(renderedTheme);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { canReadFiles } = useFilesystemReadAccess(environmentId);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);

  const filesQuery = useEnvironmentQuery(
    commit !== null && canReadFiles && environmentId !== null && cwd !== null
      ? reviewEnvironment.diffPreview({
          environmentId,
          input: { cwd, commitSha: commit.sha, metadataOnly: true },
        })
      : null,
    messages,
  );
  const files = filesQuery.data?.sources[0]?.files ?? [];
  const selectedFile = files.find((file) => file.path === selectedPath) ?? null;

  const patchQuery = useEnvironmentQuery(
    commit !== null &&
      canReadFiles &&
      environmentId !== null &&
      cwd !== null &&
      selectedFile !== null
      ? reviewEnvironment.diffPreview({
          environmentId,
          input: {
            cwd,
            commitSha: commit.sha,
            file: {
              path: selectedFile.path,
              previousPath: selectedFile.previousPath,
              sourceKind: "commit",
              ...(selectedFile.changeType ? { changeType: selectedFile.changeType } : {}),
            },
          },
        })
      : null,
    messages,
  );
  const renderablePatch =
    selectedFile === null
      ? null
      : getRenderablePatch(patchQuery.data?.sources[0]?.diff, "git-graph", {}, messages);
  const diffEntries =
    renderablePatch?.kind === "files" ? buildFileDiffEntries(renderablePatch.files) : [];
  const diffItems = diffEntries.map(({ fileDiff, fileKey, fileVersion }) => ({
    id: fileKey,
    type: "diff" as const,
    fileDiff,
    version: fileVersion,
  }));

  if (commit === null) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
        <T>Select a commit to see its details.</T>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="shrink-0 space-y-2 border-b border-border/60 p-3">
        <h2 className="text-sm font-semibold break-words text-foreground">{commit.subject}</h2>
        {commit.body.trim().length > 0 ? (
          <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">
            {commit.body}
          </p>
        ) : null}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted-foreground">
            <T>Author</T>
          </dt>
          <dd className="min-w-0 break-words text-foreground">
            {commit.authorName}
            {commit.authorEmail.length > 0 ? (
              <span className="text-muted-foreground">{` <${commit.authorEmail}>`}</span>
            ) : null}
          </dd>
          <dt className="text-muted-foreground">
            <T>Committed</T>
          </dt>
          <dd className="min-w-0 text-foreground">
            <time dateTime={commit.committedAt}>
              {formatDateTimeTimestamp(commit.committedAt, timestampFormat)}
            </time>
          </dd>
          <dt className="text-muted-foreground">
            <T>Commit</T>
          </dt>
          <dd className="min-w-0 font-mono break-all text-foreground">{commit.sha}</dd>
          {commit.parents.length > 0 ? (
            <>
              <dt className="text-muted-foreground">
                <T>Parents</T>
              </dt>
              <dd className="flex min-w-0 flex-wrap gap-1.5 font-mono text-foreground">
                {commit.parents.map((parent) => (
                  <span key={parent}>{parent.slice(0, 7)}</span>
                ))}
              </dd>
            </>
          ) : null}
          {commit.refs.length > 0 ? (
            <>
              <dt className="text-muted-foreground">
                <T>Refs</T>
              </dt>
              <dd className="flex min-w-0 flex-wrap gap-1.5">
                {commit.refs.map((ref) => (
                  <span
                    key={`${ref.kind}:${ref.name}`}
                    className={cn(
                      "max-w-32 truncate rounded px-1.5 py-0.5 text-3xs leading-none",
                      ref.kind === "local"
                        ? "bg-primary text-primary-foreground"
                        : "border border-border text-muted-foreground",
                    )}
                  >
                    {ref.name}
                  </span>
                ))}
              </dd>
            </>
          ) : null}
        </dl>
      </div>

      {!canReadFiles ? (
        <div className="flex min-h-0 flex-1 items-center justify-center p-4 text-center text-sm text-muted-foreground">
          <T>You do not have permission to read files on this server.</T>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {filesQuery.error !== null ? (
            <div className="p-4 text-sm text-destructive" role="alert">
              {filesQuery.error}
            </div>
          ) : filesQuery.data === null ? (
            <div className="flex min-h-0 flex-1 items-center justify-center p-4">
              <Spinner size="md" tone="muted" />
            </div>
          ) : files.length === 0 ? (
            <div className="flex min-h-0 flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
              <T>No changed files.</T>
            </div>
          ) : (
            <>
              <div className="max-h-56 shrink-0 overflow-auto border-b border-border/60">
                {files.map((file) => (
                  <CommitDiffFileRow
                    key={`${file.previousPath ?? ""}:${file.path}`}
                    file={file}
                    selected={file.path === selectedPath}
                    onSelect={setSelectedPath}
                  />
                ))}
              </div>
              <div className="flex min-h-0 flex-1 flex-col">
                {selectedFile === null ? (
                  <div className="flex min-h-0 flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
                    <T>Select a file to view its changes.</T>
                  </div>
                ) : patchQuery.error !== null ? (
                  <div className="p-4 text-sm text-destructive" role="alert">
                    {patchQuery.error}
                  </div>
                ) : patchQuery.data === null ? (
                  <div className="flex min-h-0 flex-1 items-center justify-center p-4">
                    <Spinner size="md" tone="muted" />
                  </div>
                ) : renderablePatch?.kind === "files" ? (
                  <StyledDiffCodeView<undefined>
                    key={selectedFile.path}
                    className="min-h-0 flex-1 overflow-auto"
                    items={diffItems}
                    options={{
                      diffStyle: "unified",
                      lineDiffType: "none",
                      overflow: "scroll",
                      theme: diffThemeName,
                      themeType: renderedTheme,
                      preferredHighlighter: PREFERRED_HIGHLIGHTER,
                      stickyHeaders: true,
                    }}
                  />
                ) : renderablePatch?.kind === "raw" ? (
                  <div className="min-h-0 flex-1 space-y-2 overflow-auto p-3">
                    <p className="text-xs text-muted-foreground">{renderablePatch.reason}</p>
                    <pre className="whitespace-pre-wrap break-words font-mono text-xs">
                      {renderablePatch.text}
                    </pre>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function CommitDiffFileRow({
  file,
  selected,
  onSelect,
}: {
  readonly file: ReviewDiffFileStat;
  readonly selected: boolean;
  readonly onSelect: (path: string) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        "flex w-full items-center gap-2 px-3 py-1.5 text-left outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        selected && "bg-accent",
      )}
      onClick={() => onSelect(file.path)}
    >
      <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{file.path}</span>
      <span className="shrink-0 text-xs tabular-nums text-diff-addition-foreground">
        +{file.additions}
      </span>
      <span className="shrink-0 text-xs tabular-nums text-diff-deletion">-{file.deletions}</span>
    </button>
  );
}
