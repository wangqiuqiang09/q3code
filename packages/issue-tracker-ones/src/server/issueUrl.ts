export function parseOnesIssueUrl(_url: URL): {
  readonly host: string;
  readonly workspace: string;
  readonly scope: string;
  readonly key: string;
} | null {
  return null;
}

export function onesIssueUrl(origin: string, teamId: string, issueId: string): string {
  const base = origin.replace(/\/+$/u, "");
  return `${base}/project/#/team/${encodeURIComponent(teamId)}/issue/${encodeURIComponent(issueId)}`;
}
