import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthSourceControlWriteScope,
  type EnvironmentId,
  type VcsCommitGraphCommit,
  type VcsGraphAction,
  type VcsGraphResetMode,
  WS_METHODS,
} from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react";
import { type Ref, useImperativeHandle, useState } from "react";

import { toBranchActionErrorMessage } from "../../components/BranchToolbar.logic";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogPanel,
  DialogTitle,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { connectionAtomRuntime } from "../../connection/runtime";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";

const repositoryState = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "environment-data:vcs:graph-repository-state",
  tag: WS_METHODS.vcsGraphRepositoryState,
  staleTimeMs: 2_000,
});
const runGraphAction = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:vcs:graph-action",
  tag: WS_METHODS.vcsRunGraphAction,
});

const actionLabels = {
  merge: msg("Merge into current branch"),
  rebase: msg("Rebase current branch onto this commit"),
  "cherry-pick": msg("Cherry-pick this commit"),
  revert: msg("Revert this commit"),
  reset: msg("Reset current branch to this commit"),
  "checkout-commit": msg("Checkout this commit (detached HEAD)"),
  "checkout-remote-branch": msg("Checkout remote branch"),
  "rename-branch": msg("Rename local branch"),
  "delete-branch": msg("Delete local branch"),
  "delete-tag": msg("Delete local tag"),
  "push-tag": msg("Push tag"),
  "stash-save": msg("Stash changes"),
  "stash-apply": msg("Apply stash"),
  "stash-pop": msg("Pop stash"),
  "stash-drop": msg("Drop stash"),
  continue: msg("Continue Git operation"),
  abort: msg("Abort Git operation"),
} satisfies Record<VcsGraphAction["kind"], string>;

function ActionSelect({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: string | null;
  options: ReadonlyArray<{ value: string; label: string }>;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger aria-label={label}>
        <SelectValue>
          {options.find((option) => option.value === value)?.label ?? label}
        </SelectValue>
      </SelectTrigger>
      <SelectPopup alignItemWithTrigger={false}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

export interface GraphRepositoryActionsHandle {
  readonly openForCommit: (commit: VcsCommitGraphCommit, kind: VcsGraphAction["kind"]) => void;
}

export function GraphRepositoryActions({
  environmentId,
  cwd,
  commit: currentCommit,
  headSha: currentHead,
  branch: currentBranch,
  onSettled,
  actionRef,
}: {
  environmentId: EnvironmentId;
  cwd: string;
  commit: VcsCommitGraphCommit | null;
  headSha: string | undefined;
  branch: string | null;
  onSettled: () => void;
  actionRef?: Ref<GraphRepositoryActionsHandle>;
}) {
  const gt = useGT();
  const messages = useMessages();
  const canWrite = useEnvironmentScope(environmentId, AuthSourceControlWriteScope);
  const state = useEnvironmentQuery(
    canWrite ? repositoryState({ environmentId, input: { cwd } }) : null,
  );
  const run = useAtomCommand(runGraphAction, { reportFailure: false });
  const [target, setTarget] = useState<{
    commit: VcsCommitGraphCommit | null;
    headSha: string | undefined;
    branch: string | null;
  } | null>(null);
  const commit = target?.commit ?? null;
  const headSha = target?.headSha;
  const branch = target?.branch ?? null;
  const [kind, setKind] = useState<VcsGraphAction["kind"] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [remote, setRemote] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [mainline, setMainline] = useState<string | null>(null);
  const [resetMode, setResetMode] = useState<VcsGraphResetMode>("mixed");
  const [forceDelete, setForceDelete] = useState(false);
  const [untracked, setUntracked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sequence = state.data?.sequence ?? null;
  const refs = commit?.refs ?? [];
  const branchNames = refs.filter((ref) => ref.kind === "local").map((ref) => ref.name);
  const remoteBranchNames = refs.filter((ref) => ref.kind === "remote").map((ref) => ref.name);
  const tagNames = refs.filter((ref) => ref.kind === "tag").map((ref) => ref.name);
  const stashEntries = state.data?.stashes ?? [];
  const remotes = state.data?.remotes ?? [];
  const resetAction = () => {
    setSelected(null);
    setRemote(null);
    setName("");
    setMainline(null);
    setResetMode("mixed");
    setForceDelete(false);
    setUntracked(false);
    setError(null);
  };
  useImperativeHandle(actionRef, () => ({
    openForCommit: (nextCommit, nextKind) => {
      resetAction();
      setKind(nextKind);
      state.refresh();
      setTarget({ commit: nextCommit, headSha: currentHead, branch: currentBranch });
    },
  }));
  const kinds: VcsGraphAction["kind"][] = [];
  if (sequence) {
    kinds.push("continue", "abort");
  } else {
    if (commit && headSha) {
      if (branch) kinds.push("merge", "rebase", "reset");
      kinds.push("cherry-pick", "revert", "checkout-commit");
    }
    if (branchNames.length > 0) kinds.push("rename-branch", "delete-branch");
    if (remoteBranchNames.length > 0) kinds.push("checkout-remote-branch");
    if (tagNames.length > 0) {
      kinds.push("delete-tag");
      if (remotes.length > 0) kinds.push("push-tag");
    }
    kinds.push("stash-save");
    if (stashEntries.length > 0) kinds.push("stash-apply", "stash-pop", "stash-drop");
  }
  const active = kind !== null && kinds.includes(kind) ? kind : null;
  const branchAction =
    active === "rename-branch" || active === "delete-branch" || active === "checkout-remote-branch";
  const tagAction = active === "delete-tag" || active === "push-tag";
  const stashAction = active === "stash-apply" || active === "stash-pop" || active === "stash-drop";
  const refOptions =
    active === "checkout-remote-branch"
      ? remoteBranchNames
      : branchAction
        ? branchNames
        : tagAction
          ? tagNames
          : [];
  const ref = selected !== null && refOptions.includes(selected) ? selected : refOptions[0];
  const stash = stashEntries.find((entry) => entry.selector === selected) ?? stashEntries[0];
  const remoteName = remote !== null && remotes.includes(remote) ? remote : remotes[0];
  const pickParent =
    (active === "cherry-pick" || active === "revert") && (commit?.parents.length ?? 0) > 1;
  const buildAction = (): VcsGraphAction | null => {
    switch (active) {
      case "merge":
      case "rebase":
      case "cherry-pick":
      case "revert":
        return commit && headSha && (!pickParent || mainline !== null)
          ? {
              kind: active,
              sha: commit.sha,
              expectedHead: headSha,
              ...(pickParent && mainline ? { mainline: Number(mainline) } : {}),
            }
          : null;
      case "reset":
        return commit && headSha
          ? { kind: active, sha: commit.sha, expectedHead: headSha, mode: resetMode }
          : null;
      case "checkout-commit":
        return commit ? { kind: active, sha: commit.sha } : null;
      case "checkout-remote-branch":
        return ref ? { kind: active, ref } : null;
      case "continue":
      case "abort":
        return sequence ? { kind: active, sequence } : null;
      case "rename-branch":
        return ref && name.trim() ? { kind: active, ref, name: name.trim() } : null;
      case "delete-branch":
        return ref ? { kind: active, ref, ...(forceDelete ? { force: true } : {}) } : null;
      case "delete-tag":
        return ref ? { kind: active, ref } : null;
      case "push-tag":
        return ref && remoteName ? { kind: active, ref, remote: remoteName } : null;
      case "stash-save":
        return { kind: active, message: name.trim(), includeUntracked: untracked };
      case "stash-apply":
      case "stash-pop":
      case "stash-drop":
        return stash ? { kind: active, selector: stash.selector, sha: stash.sha } : null;
      default:
        return null;
    }
  };
  const action = buildAction();
  const submit = async () => {
    if (!canWrite || busy || action === null || state.error !== null) return;
    setBusy(true);
    setError(null);
    const result = await run({ environmentId, input: { cwd, action } });
    setBusy(false);
    state.refresh();
    onSettled();
    if (result._tag === "Success") setTarget(null);
    else if (!isAtomCommandInterrupted(result))
      setError(toBranchActionErrorMessage(squashAtomCommandFailure(result), messages));
  };

  if (!canWrite) return null;

  return (
    <>
      <Button
        size="sm"
        variant={sequence ? "outline" : "ghost"}
        disabled={state.isPending && state.data === null}
        onClick={() => {
          resetAction();
          setKind(null);
          state.refresh();
          setTarget({ commit: currentCommit, headSha: currentHead, branch: currentBranch });
        }}
      >
        {sequence ? gt`Git operation in progress` : gt`Repository actions`}
      </Button>
      <Dialog
        open={target !== null}
        onOpenChange={(next) => {
          if (!next && !busy) setTarget(null);
        }}
      >
        <DialogPopup>
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <DialogHeader>
              <DialogTitle>
                <T>Repository actions</T>
              </DialogTitle>
              <DialogDescription>
                {[
                  branch ?? "HEAD",
                  ...(commit ? [`${commit.sha.slice(0, 7)} ${commit.subject}`] : []),
                ].join(" · ")}
              </DialogDescription>
            </DialogHeader>
            <DialogPanel>
              <ActionSelect
                label={gt`Git operation`}
                value={active}
                options={kinds.map((value) => ({ value, label: messages(actionLabels[value]) }))}
                onChange={(value) => {
                  resetAction();
                  setKind(kinds.find((candidate) => candidate === value) ?? null);
                }}
                disabled={busy || state.data === null}
              />
              {pickParent ? (
                <ActionSelect
                  label={gt`Mainline parent`}
                  value={mainline}
                  onChange={setMainline}
                  disabled={busy}
                  options={
                    commit?.parents.map((parent, index) => ({
                      value: String(index + 1),
                      label: `${index + 1} · ${parent.slice(0, 7)}`,
                    })) ?? []
                  }
                />
              ) : null}
              {branchAction || tagAction ? (
                <ActionSelect
                  label={gt`Reference`}
                  value={ref ?? null}
                  onChange={setSelected}
                  disabled={busy}
                  options={refOptions.map((value) => ({ value, label: value }))}
                />
              ) : null}
              {active === "push-tag" ? (
                <ActionSelect
                  label={gt`Remote`}
                  value={remoteName ?? null}
                  onChange={setRemote}
                  disabled={busy}
                  options={remotes.map((value) => ({ value, label: value }))}
                />
              ) : null}
              {stashAction ? (
                <ActionSelect
                  label={gt`Stash entry`}
                  value={stash?.selector ?? null}
                  onChange={setSelected}
                  disabled={busy}
                  options={stashEntries.map((entry) => ({
                    value: entry.selector,
                    label: `${entry.selector} · ${entry.subject}`,
                  }))}
                />
              ) : null}
              {stashAction && state.data?.truncated ? (
                <p className="text-xs text-muted-foreground">
                  <T>Only the newest 100 stashes are listed.</T>
                </p>
              ) : null}
              {active === "rename-branch" || active === "stash-save" ? (
                <Input
                  aria-label={active === "rename-branch" ? gt`New branch name` : gt`Stash message`}
                  placeholder={active === "rename-branch" ? gt`New branch name` : gt`Stash message`}
                  value={name}
                  onValueChange={setName}
                  disabled={busy}
                />
              ) : null}
              {active === "reset" ? (
                <>
                  <ActionSelect
                    label={gt`Reset mode`}
                    value={resetMode}
                    onChange={(value) => setResetMode(value as VcsGraphResetMode)}
                    disabled={busy}
                    options={[
                      { value: "soft", label: gt`Soft (keep staged and working changes)` },
                      { value: "mixed", label: gt`Mixed (keep working changes, unstage)` },
                      { value: "hard", label: gt`Hard (discard all local changes)` },
                    ]}
                  />
                  {resetMode === "hard" ? (
                    <p className="text-xs text-destructive">
                      <T>Hard reset permanently discards uncommitted changes.</T>
                    </p>
                  ) : null}
                </>
              ) : null}
              {active === "delete-branch" ? (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={forceDelete}
                    onChange={(event) => setForceDelete(event.target.checked)}
                    disabled={busy}
                  />
                  <T>Force delete (allow unmerged branch)</T>
                </label>
              ) : null}
              {active === "stash-save" ? (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={untracked}
                    onChange={(event) => setUntracked(event.target.checked)}
                    disabled={busy}
                  />
                  <T>Include untracked files</T>
                </label>
              ) : null}
              {error || state.error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error ?? state.error}
                </p>
              ) : null}
            </DialogPanel>
            <DialogFooter>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setTarget(null)}>
                <T>Cancel</T>
              </Button>
              <Button
                size="sm"
                type="submit"
                disabled={busy || state.isPending || action === null || state.error !== null}
              >
                <T>Run Git operation</T>
              </Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </>
  );
}
