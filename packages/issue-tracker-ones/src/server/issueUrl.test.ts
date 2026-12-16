import { describe, expect, it } from "@effect/vitest";
import { onesIssueUrl, parseOnesIssueUrl } from "./issueUrl.ts";

describe("parseOnesIssueUrl", () => {
  it("returns null for component view URLs and home pages", () => {
    expect(
      parseOnesIssueUrl(
        new URL(
          "http://ones.rd.x-sense.cn/project/#/team/Kb9oqyYU/project/XC0MMR/component/69jS6tqf/view/P5Ws6DFd",
        ),
      ),
    ).toBeNull();
    expect(parseOnesIssueUrl(new URL("http://ones.rd.x-sense.cn/project/"))).toBeNull();
  });

  it("returns null for unconfirmed issue detail URL shapes", () => {
    expect(
      parseOnesIssueUrl(
        new URL("http://ones.rd.x-sense.cn/project/#/team/Kb9oqyYU/issue/i000000000000000"),
      ),
    ).toBeNull();
    expect(
      parseOnesIssueUrl(new URL("http://ones.rd.x-sense.cn/project/#/team/team_1/issue/issue_1")),
    ).toBeNull();
  });
});

describe("onesIssueUrl", () => {
  it("builds an issue URL from origin, team id, and issue id", () => {
    expect(onesIssueUrl("http://ones.example.com", "team_1", "issue_1")).toBe(
      "http://ones.example.com/project/#/team/team_1/issue/issue_1",
    );
  });

  it("does not add a double slash when the origin ends with slashes", () => {
    expect(onesIssueUrl("http://ones.example.com/", "team_1", "issue_1")).toBe(
      "http://ones.example.com/project/#/team/team_1/issue/issue_1",
    );
    expect(onesIssueUrl("http://ones.example.com///", "team_1", "issue_1")).toBe(
      "http://ones.example.com/project/#/team/team_1/issue/issue_1",
    );
  });

  it("percent-encodes team ids and issue ids", () => {
    expect(onesIssueUrl("http://ones.example.com", "team/1", "issue 1")).toBe(
      "http://ones.example.com/project/#/team/team%2F1/issue/issue%201",
    );
  });
});
