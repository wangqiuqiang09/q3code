import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthSourceControlWriteScope, type EnvironmentId } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { toBranchActionErrorMessage } from "../../components/BranchToolbar.logic";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { vcsEnvironment } from "../../state/vcs";

export interface CreateCommitRefTarget {
  readonly sha: string;
  readonly kind: "branch" | "tag";
}

export function CreateCommitRefDialog({
  environmentId,
  cwd,
  target,
  onClose,
  onSuccess,
}: {
  environmentId: EnvironmentId;
  cwd: string;
  target: CreateCommitRefTarget | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const canWrite = useEnvironmentScope(environmentId, AuthSourceControlWriteScope);
  const createRef = useAtomCommand(vcsEnvironment.createRef, { reportFailure: false });
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const refName = name.trim();
    if (target === null || !refName || busy || !canWrite) return;
    setBusy(true);
    setError(null);
    const result = await createRef({
      environmentId,
      input: { cwd, refName, commitTarget: target },
    });
    setBusy(false);
    if (result._tag === "Success") {
      setName("");
      setError(null);
      onSuccess();
      onClose();
    } else if (!isAtomCommandInterrupted(result)) {
      setError(toBranchActionErrorMessage(squashAtomCommandFailure(result), messages));
    }
  };

  if (!canWrite) return null;

  return (
    <Dialog
      open={target !== null}
      onOpenChange={(next) => {
        if (!next && !busy) {
          setName("");
          setError(null);
          onClose();
        }
      }}
    >
      <DialogPopup>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          className="space-y-3"
        >
          <DialogHeader>
            <DialogTitle>
              {target?.kind === "tag" ? gt`Create tag here` : gt`Create branch here`}
            </DialogTitle>
            <DialogDescription>
              <span className="font-mono">{target?.sha ?? ""}</span>
            </DialogDescription>
          </DialogHeader>
          <Input
            aria-label={gt`New ref name`}
            placeholder={gt`New ref name`}
            value={name}
            onValueChange={setName}
            disabled={busy}
            required
          />
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setName("");
                setError(null);
                onClose();
              }}
            >
              <T>Cancel</T>
            </Button>
            <Button size="sm" type="submit" disabled={busy || !name.trim()}>
              <T>Create</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

export function CreateCommitRef({
  environmentId,
  cwd,
  sha,
  onSuccess,
}: {
  environmentId: EnvironmentId;
  cwd: string;
  sha: string;
  onSuccess: () => void;
}) {
  const canWrite = useEnvironmentScope(environmentId, AuthSourceControlWriteScope);
  const [kind, setKind] = useState<"branch" | "tag" | null>(null);

  if (!canWrite) return null;

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setKind("branch")}>
        <T>Create branch here</T>
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setKind("tag")}>
        <T>Create tag here</T>
      </Button>
      <CreateCommitRefDialog
        key={kind ? `${kind}:${sha}` : "closed"}
        environmentId={environmentId}
        cwd={cwd}
        target={kind === null ? null : { sha, kind }}
        onClose={() => setKind(null)}
        onSuccess={onSuccess}
      />
    </>
  );
}
