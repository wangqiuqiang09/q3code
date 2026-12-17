import { IssueTrackerKind } from "@t3tools/contracts";

export const standaloneIssueTrackers = [
  [IssueTrackerKind.make("ones"), () => import("@t3tools/issue-tracker-ones/server/driver")],
] as const;
