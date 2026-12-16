import type {
  EnvironmentId,
  VcsListRefsResult,
  VcsRef as ContractVcsRef,
} from "@t3tools/contracts";

export interface VcsRefTarget {
  readonly environmentId: EnvironmentId | null;
  readonly cwd: string | null;
  readonly query?: string | null;
  readonly refKind?: "all" | "local" | "remote";
}

export type VcsRef = ContractVcsRef;

export function vcsRefTargetKey(target: {
  readonly environmentId: EnvironmentId | null;
  readonly cwd: string | null;
  readonly query: string;
  readonly refKind?: "all" | "local" | "remote";
}): string | null {
  return target.environmentId === null || target.cwd === null
    ? null
    : JSON.stringify([target.environmentId, target.cwd, target.query, target.refKind ?? null]);
}

export function mergeBranchRefPages(pages: ReadonlyArray<VcsListRefsResult>) {
  const refs = new Map<string, VcsRef>();
  for (const page of pages) {
    for (const ref of page.refs) {
      const previous = refs.get(ref.name);
      // Older servers can return both refs for a short name that checks out the local branch.
      if (!ref.isRemote || previous === undefined || previous.isRemote) {
        refs.set(ref.name, ref);
      }
    }
  }
  return [...refs.values()];
}
