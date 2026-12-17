import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import { FetchHttpClient } from "effect/http";
import type { IssueTrackerCredential } from "@t3tools/source-control-core/server/IssueTracker";
import * as IssueTrackerHost from "@t3tools/source-control-core/server/IssueTrackerHost";

import * as OnesApi from "./OnesApi.ts";
import * as OnesIssueTracker from "./OnesIssueTracker.ts";
import {
  startOnesTestServer,
  type OnesTestAnswer,
  type OnesTestRequest,
} from "./onesTestServer.ts";
import commentsFixture from "./fixtures/comments.json" with { type: "json" };
import issueFieldsFixture from "./fixtures/issue-fields.json" with { type: "json" };
import issueFixture from "./fixtures/issue.json" with { type: "json" };
import issueStatusesFixture from "./fixtures/issue-statuses.json" with { type: "json" };
import onesqlMineFixture from "./fixtures/onesql-mine.json" with { type: "json" };
import onesqlPage2Fixture from "./fixtures/onesql-page2.json" with { type: "json" };
import teamsFixture from "./fixtures/teams.json" with { type: "json" };
import viewerFixture from "./fixtures/viewer.json" with { type: "json" };
import workflowsFixture from "./fixtures/workflows.json" with { type: "json" };

const TEAM = "Kb9oqyYU";
const ISSUE = "i000000000000000";
const ISSUE_PATH = `/openapi/v2/project/issues/${ISSUE}`;

const iso = (epochMilliseconds: number): string =>
  DateTime.formatIso(DateTime.makeUnsafe(Math.trunc(epochMilliseconds)));

function baseAnswers(
  page2: Readonly<Record<string, unknown>> = onesqlPage2Fixture,
): Readonly<Record<string, OnesTestAnswer>> {
  const issueAnswer: OnesTestAnswer = (request) => {
    const action = request.query.get("action");
    if (action === "executableWorkflow") return workflowsFixture;
    if (action === "executeWorkflow") return {};
    return issueFixture;
  };
  return {
    "GET /openapi/v2/account/teams": teamsFixture,
    "GET /openapi/v2/project/searchIssueFields": issueFieldsFixture,
    "GET /openapi/v2/project/issueStatuses": issueStatusesFixture,
    "POST /openapi/v3alpha/onesql/query": (request) => {
      const body = bodyOf(request);
      const query = Predicate.isString(body["query"]) ? body["query"] : "";
      const variables = Array.isArray(body["variables"]) ? body["variables"] : [];
      if (!query.includes("v$cursor") && query.includes("currentUser()")) return viewerFixture;
      if (variables.length > 0) return page2;
      return onesqlMineFixture;
    },
    [`GET ${ISSUE_PATH}`]: issueAnswer,
    [`POST ${ISSUE_PATH}`]: issueAnswer,
    [`GET ${ISSUE_PATH}/comments`]: commentsFixture,
    [`POST ${ISSUE_PATH}/comments`]: {},
  };
}

function bodyOf(request: OnesTestRequest): Readonly<Record<string, unknown>> {
  return Predicate.isObject(request.body) ? request.body : {};
}

function queryText(requests: ReadonlyArray<OnesTestRequest>): string {
  const request = requests.find(
    (candidate) =>
      candidate.method === "POST" && candidate.path === "/openapi/v3alpha/onesql/query",
  );
  const query = request === undefined ? undefined : bodyOf(request)["query"];
  return Predicate.isString(query) ? query : "";
}

function makeTracker(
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
  return OnesIssueTracker.make.pipe(
    Effect.provideServiceEffect(OnesApi.OnesApi, OnesApi.make),
    Effect.provide(Layer.mergeAll(FetchHttpClient.layer, host)),
  );
}

const target = { cwd: "/repo", host: "ones.cn", scope: TEAM } as const;
const issueTarget = { ...target, key: ISSUE } as const;

describe("OnesIssueTracker", () => {
  it.effect("probes the supplied credential without reading the stored one", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);
      const credential = {
        token: "tok_new",
        fields: { domain: server.origin },
      };

      const probe = yield* tracker.probeCredential(credential);

      expect(probe.account).toBe("User 1");
      expect(probe.workspace).toBe(new URL(server.origin).hostname);
      expect(probe.scopes).toEqual([{ key: TEAM, name: "Example Team 1" }]);
      const authorization = (path: string) =>
        server.requests.find((request) => request.path === path)?.authorization;
      expect(authorization("/openapi/v2/account/teams")).toBe("Bearer tok_new");
      expect(authorization("/openapi/v2/project/searchIssueFields")).toBe("Bearer tok_new");
      expect(authorization("/openapi/v3alpha/onesql/query")).toBe("Bearer tok_new");
    }),
  );

  it.effect("lists project bindings across pages and filters issues by the selected project", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer({
        ...baseAnswers(),
        "GET /openapi/v2/project/projects": (request) =>
          request.query.get("cursor") === "next"
            ? { list: [{ id: "P2", name: "Product two" }], pageInfo: { hasNextPage: false } }
            : {
                list: [{ id: "P1", name: "Product one" }],
                pageInfo: { hasNextPage: true, endCursor: "next" },
              },
      });
      const tracker = yield* makeTracker(server.origin);
      const credential = { token: "tok_new", fields: { domain: server.origin } };
      const probe = yield* tracker.probeCredential(credential);
      expect(probe.scopes).toEqual([
        { key: TEAM, name: "Example Team 1" },
        { key: `${TEAM}/P1`, name: "Product one · Example Team 1" },
        { key: `${TEAM}/P2`, name: "Product two · Example Team 1" },
      ]);
      expect(
        server.requests
          .filter((request) => request.path.endsWith("/projects"))
          .map((request) => [request.query.get("teamID"), request.authorization]),
      ).toEqual([
        [TEAM, "Bearer tok_new"],
        [TEAM, "Bearer tok_new"],
      ]);
      yield* tracker.listIssues({
        ...target,
        scope: `${TEAM}/P2`,
        state: "all",
        involvement: "assigned",
        viewer: "User 1",
        sort: "updated",
        limit: 20,
        query: "device",
        cursor: "next-issue",
      });
      const request = server.requests.at(-1)!;
      expect(request.query.get("teamID")).toBe(TEAM);
      expect(bodyOf(request)["query"]).toContain("project_uuid = ?");
      expect(bodyOf(request)["variables"]).toEqual(["P2", "device", "next-issue"]);
    }),
  );

  it.effect("falls back to ONESQL project discovery when /projects returns 403", () =>
    Effect.gen(function* () {
      const base = baseAnswers();
      const server = yield* startOnesTestServer({
        ...base,
        "GET /openapi/v2/project/projects": Response.json(
          { result: "FAIL", errorCode: "Forbidden", errorMsg: "Missing read:project:project" },
          { status: 403 },
        ),
        "POST /openapi/v3alpha/onesql/query": (request) => {
          const query = bodyOf(request)["query"];
          if (Predicate.isString(query) && query.includes("uid(field006.uuid, field006.name)")) {
            return {
              result: "SUCCESS",
              data: {
                data: [
                  { item: { field006: { uuid: "P1", name: "Alpha" } } },
                  { item: { field006: { uuid: "P1", name: "Alpha" } } },
                  { item: { field006: { uuid: "P2", name: "Beta" } } },
                ],
              },
            };
          }
          return viewerFixture;
        },
      });
      const tracker = yield* makeTracker(server.origin);
      const probe = yield* tracker.probeCredential({
        token: "tok_new",
        fields: { domain: server.origin },
      });
      expect(probe.scopes).toEqual([
        { key: TEAM, name: "Example Team 1" },
        { key: `${TEAM}/P1`, name: "Alpha · Example Team 1" },
        { key: `${TEAM}/P2`, name: "Beta · Example Team 1" },
      ]);
    }),
  );

  it.effect("refuses a comment read when an issue belongs to a different bound project", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer({
        ...baseAnswers(),
        [`GET ${ISSUE_PATH}`]: {
          result: "SUCCESS",
          data: { ...issueFixture.data, project: { id: "P1", name: "Product one" } },
        },
      });
      const tracker = yield* makeTracker(server.origin);
      const failed = yield* Effect.flip(
        tracker.getComments({
          ...issueTarget,
          scope: `${TEAM}/P2`,
          cursor: "first",
        }),
      );
      expect(failed.reason).toBe("not-found");
      expect(server.requests.some((req) => req.path.endsWith("/comments"))).toBe(false);
      const page = yield* tracker.getComments({
        ...issueTarget,
        scope: `${TEAM}/P1`,
        cursor: "first",
      });
      expect(page.comments).toHaveLength(4);
    }),
  );

  it.effect("lists assigned issues and maps their summary", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);

      const page = yield* tracker.listIssues({
        ...target,
        involvement: "assigned",
        viewer: "User 1",
        state: "all",
        sort: "updated",
        limit: 20,
      });

      const queryRequest = server.requests.find(
        (request) => request.method === "POST" && request.path === "/openapi/v3alpha/onesql/query",
      );
      expect(queryRequest?.query.get("teamID")).toBe(TEAM);
      const query = queryText(server.requests);
      expect(query).toContain("uid(field004) in (currentUser())");
      expect(query).toContain("order by field010 desc");
      expect(query).toContain("limit 0, 20");

      expect(page.items).toHaveLength(2);
      expect(page.items[0]).toEqual({
        key: "i000000000000001",
        displayKey: "XP0AG-78",
        title: "Sanitized issue title 1",
        url: `${server.origin}/project/#/team/${TEAM}/issue/i000000000000001`,
        author: { login: "User 2", name: "User 2", avatarUrl: null },
        state: { category: "open", name: "进行中" },
        createdAt: iso(1795051640659),
        updatedAt: iso(1797236428422),
        closedAt: null,
        assignees: [{ login: "User 1", name: "User 1", avatarUrl: null }],
        labels: [],
        commentCount: 0,
      });
      expect(page.items[1]?.state).toEqual({ category: "closed", name: "已完成" });
      expect(page.nextCursor).toBe("cursor-mine-1-end");
    }),
  );

  it.effect("passes the cursor through variables and reads the next page", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);
      const input = {
        ...target,
        involvement: "assigned",
        viewer: "User 1",
        state: "all",
        sort: "updated",
        limit: 20,
      } as const;

      const first = yield* tracker.listIssues(input);
      const second = yield* tracker.listIssues({ ...input, cursor: first.nextCursor ?? "" });

      const queries = server.requests.filter(
        (request) => request.method === "POST" && request.path === "/openapi/v3alpha/onesql/query",
      );
      expect(queries).toHaveLength(2);
      expect(bodyOf(queries[1]!)["variables"]).toEqual(["cursor-mine-1-end"]);
      expect(second.items).toHaveLength(2);
      const firstKeys = new Set(first.items.map((item) => item.key));
      expect(second.items.every((item) => !firstKeys.has(item.key))).toBe(true);
      expect(second.nextCursor).toBe("cursor-mine-2-end");
    }),
  );

  it.effect("returns a null cursor when the last page has no next page", () =>
    Effect.gen(function* () {
      const lastPage = {
        ...onesqlPage2Fixture,
        data: {
          ...onesqlPage2Fixture.data,
          page_info: {
            ...onesqlPage2Fixture.data.page_info,
            has_next_page: false,
          },
        },
      };
      const server = yield* startOnesTestServer(baseAnswers(lastPage));
      const tracker = yield* makeTracker(server.origin);

      const page = yield* tracker.listIssues({
        ...target,
        involvement: "assigned",
        viewer: "User 1",
        state: "all",
        sort: "updated",
        limit: 20,
        cursor: "cursor-mine-1-end",
      });

      expect(page.nextCursor).toBeNull();
    }),
  );

  it.effect("filters open issues by open status ids", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);

      yield* tracker.listIssues({
        ...target,
        involvement: "all",
        state: "open",
        sort: "updated",
        limit: 20,
      });

      const query = queryText(server.requests);
      expect(query).toContain("uid(field005) in (");
      expect(query).toContain("VXPHWboV");
      expect(query).not.toContain("DmXn9rjp");
    }),
  );

  it.effect("caches team statuses across listing, detail and state changes", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);

      yield* tracker.listIssues({
        ...target,
        involvement: "all",
        state: "open",
        sort: "updated",
        limit: 20,
      });
      yield* tracker.getIssue(issueTarget);
      yield* tracker.setState!({ ...issueTarget, state: "已验证" });

      const statusRequests = server.requests.filter(
        (request) => request.path === "/openapi/v2/project/issueStatuses",
      );
      expect(statusRequests).toHaveLength(1);
      expect(statusRequests[0]?.query.get("teamID")).toBe(TEAM);
    }),
  );

  it.effect("skips the statuses request when listing every state", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);

      yield* tracker.listIssues({
        ...target,
        involvement: "all",
        state: "all",
        sort: "updated",
        limit: 20,
      });

      const statusRequests = server.requests.filter(
        (request) => request.path === "/openapi/v2/project/issueStatuses",
      );
      expect(statusRequests).toHaveLength(0);
    }),
  );

  it.effect("rejects the mentioned involvement without querying ONESQL", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);

      const error = yield* tracker
        .listIssues({
          ...target,
          involvement: "mentioned",
          viewer: "User 1",
          state: "all",
          sort: "updated",
          limit: 20,
        })
        .pipe(Effect.flip);

      expect(error.reason).toBe("failed");
      expect(error.detail).toBe("ONES cannot list issues that mention you.");
      expect(server.requests).toHaveLength(0);
    }),
  );

  it.effect("reads the viewer from the first team of the stored credential", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);

      const viewer = yield* tracker.getViewer({ cwd: "/repo", host: "ones.cn" });

      expect(viewer).toBe("User 1");
    }),
  );

  it.effect("reads an issue detail when the empty description field is omitted", () =>
    Effect.gen(function* () {
      const { descriptionText: _omitted, ...issueWithoutDescription } = issueFixture.data;
      const answers: Readonly<Record<string, OnesTestAnswer>> = {
        ...baseAnswers(),
        [`GET ${ISSUE_PATH}`]: (request) => {
          const action = request.query.get("action");
          if (action === "executableWorkflow") return workflowsFixture;
          return { result: "SUCCESS", data: issueWithoutDescription };
        },
      };
      const server = yield* startOnesTestServer(answers);
      const tracker = yield* makeTracker(server.origin);

      const detail = yield* tracker.getIssue(issueTarget);

      expect(detail.displayKey).toBe("OPTX-145");
      expect(detail.body).toBe("");
    }),
  );

  it.effect("reads an issue detail with its conversation, states and viewer", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);

      const detail = yield* tracker.getIssue(issueTarget);

      expect(detail.key).toBe(ISSUE);
      expect(detail.displayKey).toBe("OPTX-145");
      expect(detail.title).toBe("Sanitized issue title");
      expect(detail.body).toBe("Sanitized description text.");
      expect(detail.state).toEqual({ category: "open", name: "待验证" });
      expect(detail.author).toEqual({ login: "User 1", name: "User 1", avatarUrl: null });
      expect(detail.assignees).toEqual([{ login: "User 1", name: "User 1", avatarUrl: null }]);
      expect(detail.createdAt).toBe(iso(1797247649306000 / 1000));
      expect(detail.updatedAt).toBe(iso(1797305808130000 / 1000));
      expect(detail.url).toBe(`${server.origin}/project/#/team/${TEAM}/issue/${ISSUE}`);
      expect(detail.comments).toHaveLength(4);
      expect(detail.comments[0]).toEqual({
        id: "c0000001",
        author: { login: "User 2", name: "User 2", avatarUrl: null },
        body: "Sanitized comment 1.",
        createdAt: iso(1797305795815343 / 1000),
        url: null,
      });
      expect(detail.commentCount).toBe(4);
      expect(detail.viewer).toBe("User 1");
      expect(detail.viewerPermissions).toEqual({
        setState: true,
        comment: true,
        edit: false,
        labels: false,
        assignees: false,
      });
      expect(detail.states).toHaveLength(5);
      expect(detail.states[0]).toEqual({ category: "open", name: "待验证" });
      expect(detail.states.slice(1)).toEqual([
        { category: "closed", name: "已验证" },
        { category: "open", name: "待处理" },
        { category: "open", name: "挂起" },
        { category: "open", name: "转需求" },
      ]);
      expect(detail.events).toEqual([]);
      expect(detail.linkedPullRequests).toEqual([]);
      expect(detail.commentsCursor).toBeNull();
      expect(detail.labels).toEqual([]);
    }),
  );

  it.effect("keeps the issue readable when the API key cannot read its comments", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer({
        ...baseAnswers(),
        [`GET ${ISSUE_PATH}/comments`]: () =>
          Response.json(
            { result: "FAIL", errorCode: "Forbidden", errorMsg: "Comment access denied" },
            { status: 403 },
          ),
      });
      const tracker = yield* makeTracker(server.origin);

      const detail = yield* tracker.getIssue(issueTarget);
      expect(detail.title).toBe("Sanitized issue title");
      expect(detail.comments).toEqual([]);
      expect(detail.commentsUnavailable).toBe(true);
      expect(detail.viewerPermissions?.comment).toBe(false);

      const denied = yield* Effect.flip(tracker.getComments({ ...issueTarget, cursor: "first" }));
      expect(denied.detail).toBe("Comment access denied");
    }),
  );

  it.effect("returns every comment and ignores the cursor", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);

      const page = yield* tracker.getComments({ ...issueTarget, cursor: "ignored" });

      expect(page.comments).toHaveLength(4);
      expect(page.comments[0]).toEqual({
        id: "c0000001",
        author: { login: "User 2", name: "User 2", avatarUrl: null },
        body: "Sanitized comment 1.",
        createdAt: iso(1797305795815343 / 1000),
        url: null,
      });
      expect(page.nextCursor).toBeNull();
      const request = server.requests.find(
        (candidate) => candidate.method === "GET" && candidate.path === `${ISSUE_PATH}/comments`,
      );
      expect(request?.query.has("cursor")).toBe(false);
    }),
  );

  it.effect("posts comments with the same body for every audience", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);

      yield* tracker.comment!({ ...issueTarget, body: "收到" });
      yield* tracker.comment!({ ...issueTarget, body: "收到", audience: "internal" });

      const posts = server.requests.filter(
        (request) => request.method === "POST" && request.path === `${ISSUE_PATH}/comments`,
      );
      expect(posts).toHaveLength(2);
      for (const post of posts) {
        expect(post.query.get("teamID")).toBe(TEAM);
        expect(post.body).toEqual({ text: "收到" });
      }
    }),
  );

  it.effect("moves the issue through the workflow ending in the requested state", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);

      yield* tracker.setState!({ ...issueTarget, state: "已验证" });

      const executed = server.requests.find(
        (request) => request.method === "POST" && request.path === ISSUE_PATH,
      );
      expect(executed?.query.get("teamID")).toBe(TEAM);
      expect(executed?.query.get("action")).toBe("executeWorkflow");
      expect(executed?.body).toEqual({ id: "LHbgr8Mb" });
    }),
  );

  it.effect("does not execute a workflow when the target is the current state", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);

      yield* tracker.setState!({ ...issueTarget, state: " 待验证 " });

      expect(server.requests.filter((request) => request.method === "POST")).toHaveLength(0);
    }),
  );

  it.effect("rejects a state no executable workflow reaches", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);

      const error = yield* tracker.setState!({ ...issueTarget, state: "不存在的状态" }).pipe(
        Effect.flip,
      );

      expect(error.reason).toBe("failed");
      expect(error.detail).toContain("不存在的状态");
    }),
  );

  it.effect("declares its descriptor and capabilities", () =>
    Effect.gen(function* () {
      const server = yield* startOnesTestServer(baseAnswers());
      const tracker = yield* makeTracker(server.origin);

      expect(tracker.standalone).toEqual({
        tracker: OnesApi.KIND,
        displayName: "ONES",
        host: "ones.cn",
        scopeNoun: "project",
        credential: {
          label: "Personal API key",
          helpUrl: null,
          fields: [{ key: "domain", label: "Domain", placeholder: "ones.example.com" }],
        },
      });
      expect(tracker.capabilities).toEqual({
        create: false,
        edit: false,
        comment: true,
        labels: false,
        assignees: false,
        reactions: false,
        templates: false,
        linkedPullRequests: false,
        events: false,
        search: true,
      });
    }),
  );
});
