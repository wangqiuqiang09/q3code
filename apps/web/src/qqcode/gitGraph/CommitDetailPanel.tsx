import type { EnvironmentId, ReviewDiffFileStat, VcsCommitGraphCommit } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useMessages } from "gt-react";
import { GitBranchIcon, GlobeIcon, TagIcon } from "lucide-react";
import { useState } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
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
import { Button } from "../../components/ui/button";
import { Spinner } from "../../components/ui/spinner";

const ReviewedPaths = Schema.NullOr(Schema.Array(Schema.String));

interface CommitDetailPanelProps {
  readonly environmentId: EnvironmentId | null;
  readonly cwd: string | null;
  readonly commit: VcsCommitGraphCommit | null;
  readonly workingTree: boolean;
  readonly workingTreeBaseSha: string | null;
  readonly comparisonBaseSha: string | null;
  readonly loadedShas: ReadonlySet<string>;
  readonly onSelectParent: (sha: string) => void;
}

export function CommitDetailPanel({
  environmentId,
  cwd,
  commit,
  workingTree,
  workingTreeBaseSha,
  comparisonBaseSha,
  loadedShas,
  onSelectParent,
}: CommitDetailPanelProps) {
  const messages = useMessages();
  const renderedTheme = useRenderedAppearance();
  const diffThemeName = useDiffThemeName(renderedTheme);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { canReadFiles } = useFilesystemReadAccess(environmentId);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);

  const { copyToClipboard, isCopied } = useCopyToClipboard();
  const { copyToClipboard: copyFilePath, isCopied: isFilePathCopied } = useCopyToClipboard();
  const [reviewedPaths, setReviewedPaths] = useLocalStorage(
    `qqcode:git-graph-review:${JSON.stringify([environmentId, cwd, comparisonBaseSha, commit?.sha])}`,
    null,
    ReviewedPaths,
  );
  const sourceKind = workingTree ? "working-tree" : "commit";
  const target =
    cwd !== null && (commit !== null || workingTree)
      ? commit === null
        ? {
            cwd,
            sourceKind: "working-tree" as const,
            ...(workingTreeBaseSha ? { workingTreeBaseSha } : {}),
          }
        : { cwd, commitSha: commit.sha, ...(comparisonBaseSha ? { comparisonBaseSha } : {}) }
      : null;

  const preview = target ? { ...target, metadataOnly: true } : null;
  const filesQuery = useEnvironmentQuery(
    preview && canReadFiles && environmentId !== null
      ? reviewEnvironment.diffPreview({
          environmentId,
          input: preview,
        })
      : null,
    messages,
  );
  const filesSource = filesQuery.data?.sources.find((source) => source.kind === sourceKind);
  const expectedBase = comparisonBaseSha ?? workingTreeBaseSha;
  const comparisonUnsupported =
    expectedBase !== null && filesSource !== undefined && filesSource.baseRef !== expectedBase;
  const files = comparisonUnsupported ? [] : (filesSource?.files ?? []);
  const selectedFile = files.find((file) => file.path === selectedPath) ?? files[0] ?? null;
  const reviewActive = !workingTree && reviewedPaths !== null;
  const isFileReviewed =
    selectedFile !== null && reviewedPaths?.includes(selectedFile.path) === true;
  const toggleReviewed = (path: string) =>
    setReviewedPaths((current) =>
      current === null
        ? null
        : current.includes(path)
          ? current.filter((candidate) => candidate !== path)
          : [...current, path],
    );

  const patchQuery = useEnvironmentQuery(
    target && preview && canReadFiles && environmentId !== null && selectedFile !== null
      ? reviewEnvironment.diffFilePatch({
          environmentId,
          input: {
            preview,
            cacheKey: JSON.stringify([
              commit?.sha,
              expectedBase,
              selectedFile.path,
              selectedFile.previousPath,
            ]),
            request: {
              ...target,
              file: {
                path: selectedFile.path,
                previousPath: selectedFile.previousPath,
                sourceKind,
                ...(selectedFile.changeType ? { changeType: selectedFile.changeType } : {}),
              },
            },
          },
        })
      : null,
    messages,
  );
  const patchSource = patchQuery.data;
  const renderablePatch =
    selectedFile === null || (expectedBase !== null && patchSource?.baseRef !== expectedBase)
      ? null
      : getRenderablePatch(patchSource?.diff, "git-graph", {}, messages);
  const diffEntries =
    renderablePatch?.kind === "files" ? buildFileDiffEntries(renderablePatch.files) : [];
  const diffItems = diffEntries.map(({ fileDiff, fileKey, fileVersion }) => ({
    id: fileKey,
    type: "diff" as const,
    fileDiff,
    version: fileVersion,
  }));

  if (commit === null && !workingTree) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
        <T>Select a commit to see its details.</T>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {commit === null ? null : (
        <details className="max-h-[40%] shrink-0 overflow-auto border-b border-border/60 bg-muted/20 px-3 py-2">
          <summary className="cursor-pointer break-words text-xs font-semibold text-foreground select-none">
            {commit.subject}
          </summary>
          {commit.body.trim().length > 0 ? (
            <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">
              {commit.body}
            </p>
          ) : null}
          <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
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
            <dd className="flex min-w-0 flex-wrap items-center gap-2 font-mono break-all text-foreground">
              <span>{commit.sha}</span>
              <Button size="sm" variant="ghost" onClick={() => copyToClipboard(commit.sha)}>
                {isCopied ? <T>Copied</T> : <T>Copy SHA</T>}
              </Button>
            </dd>
            {commit.parents.length > 0 ? (
              <>
                <dt className="text-muted-foreground">
                  <T>Parents</T>
                </dt>
                <dd className="flex min-w-0 flex-wrap gap-1.5 font-mono text-foreground">
                  {commit.parents.map((parent) =>
                    loadedShas.has(parent) ? (
                      <button
                        key={parent}
                        type="button"
                        className="rounded bg-muted/70 px-1.5 py-0.5 text-2xs transition-colors hover:bg-accent hover:text-foreground"
                        onClick={() => onSelectParent(parent)}
                      >
                        {parent.slice(0, 7)}
                      </button>
                    ) : (
                      <span
                        key={parent}
                        className="rounded bg-muted/40 px-1.5 py-0.5 text-2xs text-muted-foreground"
                      >
                        {parent.slice(0, 7)}
                      </span>
                    ),
                  )}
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
                        "inline-flex max-w-36 items-center gap-1 truncate rounded px-1.5 py-0.5 text-3xs font-medium leading-none",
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
                      <span className="truncate">{ref.name}</span>
                    </span>
                  ))}
                </dd>
              </>
            ) : null}
          </dl>
        </details>
      )}

      {!canReadFiles ? (
        <div className="flex min-h-0 flex-1 items-center justify-center p-4 text-center text-sm text-muted-foreground">
          <T>You do not have permission to read files on this server.</T>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {filesQuery.error !== null ? (
            <div className="p-4 text-sm text-destructive" role="alert">
              {filesQuery.error}
            </div>
          ) : filesQuery.data === null ? (
            <div className="flex min-h-0 flex-1 items-center justify-center p-4">
              <Spinner size="md" tone="muted" />
            </div>
          ) : comparisonUnsupported ? (
            <p role="status" className="p-4 text-sm text-muted-foreground">
              <T>This server does not support this comparison.</T>
            </p>
          ) : files.length === 0 ? (
            <div className="flex min-h-0 flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
              <T>No changed files.</T>
            </div>
          ) : (
            <>
              <div className="flex max-h-32 shrink-0 flex-col border-b border-border/60 bg-muted/10 md:max-h-full md:w-64 md:border-r md:border-b-0">
                {!workingTree ? (
                  <div className="flex items-center justify-between border-b border-border/60 px-2 py-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setReviewedPaths(reviewActive ? null : [])}
                    >
                      {reviewActive ? <T>End review</T> : <T>Start review</T>}
                    </Button>
                    {reviewActive ? (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {files.filter((file) => reviewedPaths.includes(file.path)).length}/
                        {files.length}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                <div className="min-h-0 overflow-auto">
                  {files.map((file) => (
                    <CommitDiffFileRow
                      key={`${file.previousPath ?? ""}:${file.path}`}
                      file={file}
                      selected={file.path === selectedFile?.path}
                      pendingReview={reviewActive && !reviewedPaths.includes(file.path)}
                      onSelect={setSelectedPath}
                    />
                  ))}
                </div>
              </div>
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                {selectedFile ? (
                  <div className="flex flex-wrap items-center gap-1 border-b border-border/60 px-2 py-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => copyFilePath(selectedFile.path)}
                    >
                      {isFilePathCopied ? <T>Copied</T> : <T>Copy file path</T>}
                    </Button>
                    {reviewActive ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-pressed={isFileReviewed}
                        onClick={() => toggleReviewed(selectedFile.path)}
                      >
                        {isFileReviewed ? <T>Mark as unreviewed</T> : <T>Mark as reviewed</T>}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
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
                ) : expectedBase !== null && patchSource?.baseRef !== expectedBase ? (
                  <p role="status" className="p-4 text-sm text-muted-foreground">
                    <T>This server does not support this comparison.</T>
                  </p>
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
  pendingReview,
  onSelect,
}: {
  readonly file: ReviewDiffFileStat;
  readonly selected: boolean;
  readonly pendingReview: boolean;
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
      <span
        className={cn(
          "min-w-0 flex-1 truncate font-mono text-xs text-foreground",
          pendingReview && "font-bold",
        )}
      >
        {file.path}
      </span>
      <span className="shrink-0 text-xs tabular-nums text-diff-addition-foreground">
        +{file.additions}
      </span>
      <span className="shrink-0 text-xs tabular-nums text-diff-deletion">-{file.deletions}</span>
    </button>
  );
}
