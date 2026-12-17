import { describe, expect, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { FetchHttpClient } from "effect/http";
import type { IssueTrackerCredential } from "@t3tools/source-control-core/server/IssueTracker";
import * as IssueTrackerHost from "@t3tools/source-control-core/server/IssueTrackerHost";

import * as OnesApi from "./OnesApi.ts";
import { startOnesTestServer, type OnesTestAnswer } from "./onesTestServer.ts";
import teamsFixture from "./fixtures/teams.json" with { type: "json" };
import onesqlMineFixture from "./fixtures/onesql-mine.json" with { type: "json" };
import issueFixture from "./fixtures/issue.json" with { type: "json" };
import issueFieldsFixture from "./fixtures/issue-fields.json" with { type: "json" };
import issueStatusesFixture from "./fixtures/issue-statuses.json" with { type: "json" };
import commentsFixture from "./fixtures/comments.json" with { type: "json" };
import workflowsFixture from "./fixtures/workflows.json" with { type: "json" };

const TEAM = "Kb9oqyYU";
const ISSUE = "i000000000000000";

function makeApi(
  origin: string,
  stored: Option.Option<IssueTrackerCredential> = Option.some({
    token: "tok_stored",
    fields: { domain: origin },
  }),
) {
  const host = Layer.succeed(
    IssueTrackerHost.IssueTrackerHost,
    IssueTrackerHost.IssueTrackerHost.of({
      credentials: { get: () => Effect.succeed(stored) },
    }),
  );
  return OnesApi.make.pipe(Effect.provide(Layer.mergeAll(FetchHttpClient.layer, host)));
}

const attemptTeams = (answer: OnesTestAnswer) =>
  Effect.gen(function* () {
    const server = yield* startOnesTestServer({ "GET /openapi/v2/account/teams": answer });
    const api = yield* makeApi(server.origin);
    return yield* api.teams().pipe(Effect.flip);
  });

describe("resolveOnesOrigin", () => {
  it("normalizes ONES domains and rejects values that are not an http origin", () => {
    expect(OnesApi.resolveOnesOrigin("ones.example.com")).toBe("https://ones.example.com");
    expect(OnesApi.resolveOnesOrigin("https://ones.example.com/")).toBe("https://ones.example.com");
    expect(OnesApi.resolveOnesOrigin("http://127.0.0.1:8080")).toBe("http://127.0.0.1:8080");
    expect(OnesApi.resolveOnesOrigin("http://ones.example.com/")).toBe("http://ones.example.com");
    expect(OnesApi.resolveOnesOrigin("")).toBeNull();
    expect(OnesApi.resolveOnesOrigin("ones.example.com/openapi")).toBeNull();
    expect(OnesApi.resolveOnesOrigin("ftp://ones.example.com")).toBeNull();
  });
});

describe("OnesApi", () => {
  it.effect("authenticates with the stored API key and sends the team as a query parameter", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer({
        "GET /openapi/v2/account/teams": teamsFixture,
        "GET /openapi/v2/project/issues/issue_1": issueFixture,
      });
      const api = yield* makeApi(server.origin);

      const teams = yield* api.teams();
      expect(teams).toEqual([{ id: TEAM, name: "Example Team 1" }]);

      const issue = yield* api.issue({ teamId: "team_1", issueId: "issue_1" });
      expect(issue.id).toBe(ISSUE);
      expect(issue.displayId).toBe("OPTX-145");
      expect(server.requests[0]?.authorization).toBe("Bearer tok_stored");
      expect(server.requests).toHaveLength(2);
      expect(server.requests[1]?.path).toBe("/openapi/v2/project/issues/issue_1");
      expect(server.requests[1]?.query.get("teamID")).toBe("team_1");
    }),
  );

  it.effect("maps HTTP status codes to tracker failures", () =>
    Effect.gen(function* () {
      const unauthorized = yield* attemptTeams(Response.json({}, { status: 401 }));
      expect(unauthorized.reason).toBe("unauthenticated");
      expect(unauthorized.detail).toBe("ONES rejected the API key.");

      const forbidden = yield* attemptTeams(
        Response.json(
          { result: "FAIL", errorCode: "Forbidden", errorMsg: "No access to this team" },
          { status: 403 },
        ),
      );
      expect(forbidden.reason).toBe("failed");
      expect(forbidden.detail).toContain("No access to this team");

      const missing = yield* attemptTeams(Response.json({}, { status: 404 }));
      expect(missing.reason).toBe("not-found");

      const before = yield* Clock.currentTimeMillis;
      const limited = yield* attemptTeams(
        Response.json({}, { status: 429, headers: { "retry-after": "120" } }),
      );
      const after = yield* Clock.currentTimeMillis;
      expect(limited.reason).toBe("rate-limited");
      expect(limited.retryAt).toBeGreaterThanOrEqual(before + 120_000);
      expect(limited.retryAt).toBeLessThanOrEqual(after + 120_000);

      const broken = yield* attemptTeams(Response.json({}, { status: 500 }));
      expect(broken.reason).toBe("failed");
    }),
  );

  it.effect("maps failure envelopes on successful HTTP responses", () =>
    Effect.gen(function* () {
      const rejected = yield* attemptTeams({
        result: "FAIL",
        errorCode: "InvalidParameter",
        errorMsg: "ONES rejected the request parameters",
      });
      expect(rejected.reason).toBe("failed");
      expect(rejected.detail).toContain("ONES rejected the request parameters");

      const server = yield* startOnesTestServer({
        "POST /openapi/v3alpha/onesql/query": {
          result: "FAIL",
          error_code: "InvalidParameter",
          error_msg: "ONESQL query was rejected",
        },
      });
      const api = yield* makeApi(server.origin);
      const query = yield* api
        .query({ teamId: TEAM, query: "select uuid from issue limit 1" })
        .pipe(Effect.flip);
      expect(query.reason).toBe("failed");
      expect(query.detail).toContain("ONESQL query was rejected");
    }),
  );

  it.effect(
    "reports an unauthenticated failure when no credential is stored or the domain is missing",
    () =>
      Effect.gen(function* () {
        const unconnectedServer = yield* startOnesTestServer({});
        const unconnected = yield* makeApi(unconnectedServer.origin, Option.none());
        const missing = yield* unconnected.teams().pipe(Effect.flip);
        expect(missing.reason).toBe("unauthenticated");
        expect(missing.detail).toBe("ONES is not connected on this server.");

        const domainServer = yield* startOnesTestServer({});
        const invalid = yield* makeApi(
          domainServer.origin,
          Option.some({ token: "tok_stored", fields: { domain: "" } }),
        );
        const missingDomain = yield* invalid.teams().pipe(Effect.flip);
        expect(missingDomain.reason).toBe("unauthenticated");
        expect(missingDomain.detail).toBe("Enter the ONES domain as ones.example.com.");
      }),
  );

  it.effect("reports a failed lookup when the ONES host cannot be reached", () =>
    Effect.gen(function* () {
      const origin = yield* Effect.scoped(
        Effect.gen(function* () {
          const server = yield* startOnesTestServer({});
          return server.origin;
        }),
      );
      const api = yield* makeApi(
        origin,
        Option.some({ token: "tok_stored", fields: { domain: origin } }),
      );
      const failed = yield* api.teams().pipe(Effect.flip);
      expect(failed.reason).toBe("failed");
      expect(failed.detail).toBe("ONES could not be reached.");
    }),
  );

  it.effect("lists teams and runs ONESQL queries with teamID and variables", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer({
        "GET /openapi/v2/account/teams": teamsFixture,
        "POST /openapi/v3alpha/onesql/query": onesqlMineFixture,
      });
      const api = yield* makeApi(server.origin);
      const teams = yield* api.teams();
      expect(teams).toHaveLength(1);

      const query = "select uuid from issue where v$cursor > '' order by field010 desc limit 0, 2";
      const page = yield* api.query({ teamId: TEAM, query, variables: [] });
      expect(page.items).toHaveLength(2);
      expect(page.hasNextPage).toBe(true);
      expect(page.endCursor).toBe("cursor-mine-1-end");
      const request = server.requests[1];
      expect(request?.method).toBe("POST");
      expect(request?.path).toBe("/openapi/v3alpha/onesql/query");
      expect(request?.query.get("teamID")).toBe(TEAM);
      expect(request?.body).toEqual({ query, variables: [] });

      const withVariables = "select uuid from issue limit 1";
      yield* api.query({ teamId: TEAM, query: withVariables, variables: ["x"] });
      expect(server.requests[2]?.body).toEqual({ query: withVariables, variables: ["x"] });
    }),
  );

  it.effect("reads every issue field from the fixture", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer({
        "GET /openapi/v2/project/searchIssueFields": issueFieldsFixture,
      });
      const api = yield* makeApi(server.origin);
      const fields = yield* api.issueFields({ teamId: TEAM });
      expect(fields).toHaveLength(785);
      for (const field of fields) expect(typeof field.fieldType).toBe("string");
      expect(server.requests[0]?.query.get("teamID")).toBe(TEAM);
      expect(server.requests[0]?.query.get("limit")).toBe("500");
    }),
  );

  it.effect("pages issue fields by pageInfo endCursor and deduplicates shared ids", () =>
    Effect.gen(function* () {
      const pageOne = {
        result: "SUCCESS",
        data: {
          list: [
            { id: "field028", name: "First 28", fieldType: "text" },
            { id: "field029", name: "First 29", fieldType: "text" },
          ],
          pageInfo: { hasNextPage: true, endCursor: "500" },
        },
      };
      const pageTwo = {
        result: "SUCCESS",
        data: {
          list: [
            { id: "field029", name: "Second 29", fieldType: "text" },
            { id: "field030", name: "Third 30", fieldType: "text" },
          ],
          pageInfo: { hasNextPage: false, endCursor: "501" },
        },
      };
      const server = yield* startOnesTestServer({
        "GET /openapi/v2/project/searchIssueFields": (request) =>
          request.query.get("cursor") === "500" ? pageTwo : pageOne,
      });
      const api = yield* makeApi(server.origin);
      const fields = yield* api.issueFields({ teamId: TEAM });
      expect(fields).toEqual([
        { id: "field028", name: "First 28", fieldType: "text" },
        { id: "field029", name: "First 29", fieldType: "text" },
        { id: "field030", name: "Third 30", fieldType: "text" },
      ]);
      expect(server.requests).toHaveLength(2);
      expect(server.requests[0]?.query.get("cursor")).toBeNull();
      expect(server.requests[1]?.query.get("cursor")).toBe("500");
    }),
  );

  it.effect("stops paging issue fields when the next cursor repeats the current cursor", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer({
        "GET /openapi/v2/project/searchIssueFields": (request) => ({
          result: "SUCCESS",
          data: {
            list: [
              request.query.get("cursor") === "repeat"
                ? { id: "field_2", name: "Second", fieldType: "text" }
                : { id: "field_1", name: "First", fieldType: "text" },
            ],
            pageInfo: { hasNextPage: true, endCursor: "repeat" },
          },
        }),
      });
      const api = yield* makeApi(server.origin);
      const fields = yield* api.issueFields({ teamId: TEAM });
      expect(fields).toEqual([
        { id: "field_1", name: "First", fieldType: "text" },
        { id: "field_2", name: "Second", fieldType: "text" },
      ]);
      expect(server.requests).toHaveLength(2);
      expect(server.requests[0]?.query.get("cursor")).toBeNull();
      expect(server.requests[1]?.query.get("cursor")).toBe("repeat");
    }),
  );

  it.effect("reads issue statuses and their names from the fixture", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer({
        "GET /openapi/v2/project/issueStatuses": issueStatusesFixture,
      });
      const api = yield* makeApi(server.origin);
      const statuses = yield* api.issueStatuses({ teamId: TEAM });
      expect(statuses).toHaveLength(172);
      expect(statuses.find((status) => status.id === "VXPHWboV")?.name).toBe("待验证");
      expect(server.requests[0]?.query.get("teamID")).toBe(TEAM);
      expect(server.requests[0]?.query.get("limit")).toBe("100");
    }),
  );

  it.effect("pages issue statuses by pageInfo endCursor", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer({
        "GET /openapi/v2/project/issueStatuses": (request) =>
          request.query.get("cursor") === "status-1"
            ? {
                result: "SUCCESS",
                data: {
                  list: [
                    { id: "status_2", name: "Second copy", category: "in_progress" },
                    { id: "status_3", name: "Third", category: "done" },
                  ],
                  pageInfo: { hasNextPage: false, endCursor: "status-2" },
                },
              }
            : {
                result: "SUCCESS",
                data: {
                  list: [
                    { id: "status_1", name: "First", category: "to_do" },
                    { id: "status_2", name: "Second", category: "in_progress" },
                  ],
                  pageInfo: { hasNextPage: true, endCursor: "status-1" },
                },
              },
      });
      const api = yield* makeApi(server.origin);
      const statuses = yield* api.issueStatuses({ teamId: TEAM });
      expect(statuses).toEqual([
        { id: "status_1", name: "First", category: "to_do" },
        { id: "status_2", name: "Second", category: "in_progress" },
        { id: "status_3", name: "Third", category: "done" },
      ]);
      expect(server.requests).toHaveLength(2);
      expect(server.requests[1]?.query.get("cursor")).toBe("status-1");
    }),
  );

  it.effect("reads issue comments", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer({
        "GET /openapi/v2/project/issues/i000000000000000/comments": commentsFixture,
      });
      const api = yield* makeApi(server.origin);
      const page = yield* api.comments({ teamId: TEAM, issueId: ISSUE });
      expect(page.comments).toHaveLength(4);
      expect(page.nextCursor).toBeNull();
      expect(page.comments[0]?.id).toBe("c0000001");
      expect(server.requests[0]?.path).toBe("/openapi/v2/project/issues/i000000000000000/comments");
      expect(server.requests[0]?.query.get("teamID")).toBe(TEAM);
    }),
  );

  it.effect("adds comments, lists executable workflows, and executes a workflow", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer({
        "GET /openapi/v2/project/issues/i000000000000000": (request) =>
          request.query.get("action") === "executableWorkflow"
            ? workflowsFixture
            : { result: "SUCCESS", data: {} },
        "POST /openapi/v2/project/issues/i000000000000000/comments": {
          result: "SUCCESS",
          data: { id: "c_new" },
        },
        "POST /openapi/v2/project/issues/i000000000000000": {
          result: "SUCCESS",
          data: {},
        },
      });
      const api = yield* makeApi(server.origin);

      yield* api.addComment({ teamId: TEAM, issueId: ISSUE, body: "A comment" });
      const added = server.requests[0];
      expect(added?.method).toBe("POST");
      expect(added?.path).toBe(`/openapi/v2/project/issues/${ISSUE}/comments`);
      expect(added?.query.get("teamID")).toBe(TEAM);
      expect(added?.body).toEqual({ text: "A comment" });

      const workflows = yield* api.executableWorkflows({ teamId: TEAM, issueId: ISSUE });
      expect(workflows).toHaveLength(4);
      expect(workflows[0]).toEqual({
        id: "LHbgr8Mb",
        name: "已验证",
        start: "VXPHWboV",
        end: "DmXn9rjp",
      });
      expect(server.requests[1]?.query.get("action")).toBe("executableWorkflow");

      yield* api.executeWorkflow({ teamId: TEAM, issueId: ISSUE, workflowId: "LHbgr8Mb" });
      const executed = server.requests[2];
      expect(executed?.method).toBe("POST");
      expect(executed?.query.get("action")).toBe("executeWorkflow");
      expect(executed?.body).toEqual({ id: "LHbgr8Mb" });
    }),
  );

  it.effect("lists projects with pagination.hasMore/cursor and omitted pageInfo", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer({
        "GET /openapi/v2/project/projects": (request) =>
          request.query.get("cursor") === "c1"
            ? {
                result: "SUCCESS",
                data: {
                  list: [{ id: "P2", name: "Project Two" }],
                },
              }
            : {
                result: "SUCCESS",
                data: {
                  list: [{ id: "P1", name: "Project One" }],
                  pagination: { hasMore: true, cursor: "c1" },
                },
              },
      });
      const api = yield* makeApi(server.origin);
      const projects = yield* api.projects({ teamId: TEAM });
      expect(projects).toEqual([
        { id: "P1", name: "Project One" },
        { id: "P2", name: "Project Two" },
      ]);
      expect(server.requests).toHaveLength(2);
      expect(server.requests[1]?.query.get("cursor")).toBe("c1");
    }),
  );
});
