import { IssueTrackerAccountId, IssueTrackerKind } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  boundIssueTrackerScopes,
  issueTrackerBindingFor,
  issueTrackerSummary,
} from "./issueTrackers.ts";

describe("boundIssueTrackerScopes", () => {
  it("keeps each account's teams apart, and binds new picks with that account", () => {
    const tracker = IssueTrackerKind.make("linear");
    const second = { tracker, accountId: IssueTrackerAccountId.make("second") };
    const binding = issueTrackerBindingFor(second, [], ["ENG", "OPS"]) ?? undefined;
    expect(binding).toEqual({ ...second, scope: "ENG", additionalScopes: ["OPS"] });
    expect(boundIssueTrackerScopes(second, binding)).toEqual(["ENG", "OPS"]);
    expect(boundIssueTrackerScopes({ tracker }, binding)).toEqual([]);
  });
});

describe("issueTrackerSummary", () => {
  const summary = (displayName: string, scopeNoun: string, credentialLabel: string) =>
    issueTrackerSummary(
      {
        tracker: IssueTrackerKind.make("ones"),
        displayName,
        host: "tracker.example.com",
        scopeNoun,
        credential: { label: credentialLabel, helpUrl: null },
        connected: true,
        account: "alice",
        detail: null,
        scopes: [],
      },
      {},
    );

  it("picks the article from the display name's first letter", () => {
    expect(summary("ONES", "project", "Personal API key")).toBe(
      "Connected as alice · no projects linked yet. Link one to an ONES project to list its issues.",
    );
    expect(summary("Linear", "team", "API token")).toBe(
      "Connected as alice · no projects linked yet. Link one to a Linear team to list its issues.",
    );
    expect(summary("Jira", "project", "API token")).toBe(
      "Connected as alice · no projects linked yet. Link one to a Jira project to list its issues.",
    );
  });
});
