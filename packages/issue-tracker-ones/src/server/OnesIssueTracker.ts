/**
 * ONES as an issue tracker. A scope is a team id (`Kb9oqyYU`) and an issue key its own UUID.
 * A status is closed when its category is done, and an issue moves only along the executable
 * workflows its team offers; each workflow ends at the state it reaches.
 */
import * as Cache from "effect/Cache";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import {
  type IssueActor,
  type IssueCapabilities,
  type IssueComment,
  type IssueState,
  type IssueViewerPermissions,
  type StandaloneIssueTrackerDescriptor,
} from "@t3tools/contracts";
import type { IssueTrackerCredential } from "@t3tools/source-control-core/server/IssueTracker";
import type {
  StandaloneIssueTrackerApi,
  TrackerIssueSummary,
} from "@t3tools/source-control-core/server/IssueTracker";

import { onesIssueUrl, parseOnesIssueUrl } from "./issueUrl.ts";
import * as OnesApi from "./OnesApi.ts";
import { buildIssueListQuery, findIssueFieldIds, type OnesIssueFieldIds } from "./onesql.ts";

const DESCRIPTOR: StandaloneIssueTrackerDescriptor = {
  tracker: OnesApi.KIND,
  displayName: "ONES",
  host: "ones.cn",
  scopeNoun: "project",
  credential: {
    label: "Personal API key",
    helpUrl: null,
    fields: [{ key: "domain", label: "Domain", placeholder: "ones.example.com" }],
  },
};

function parseScope(scope: string) {
  const [teamId, projectId] = scope.split("/");
  return { teamId: teamId ?? scope, projectId };
}

const CAPABILITIES: IssueCapabilities = {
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
};

function toActor(value: unknown): IssueActor | null {
  if (!Predicate.isObject(value)) return null;
  const name = Predicate.isString(value["name"]) ? value["name"] : null;
  const uuid = Predicate.isString(value["uuid"]) ? value["uuid"] : null;
  const id = Predicate.isString(value["id"]) ? value["id"] : null;
  const login = name?.trim() || uuid?.trim() || id?.trim() || "";
  if (login.length === 0) return null;
  return { login, name, avatarUrl: null };
}

function extractProject(value: unknown): OnesApi.OnesProject | null {
  if (!Predicate.isObject(value)) return null;
  const uuid = Predicate.isString(value["uuid"]) ? value["uuid"].trim() : "";
  const id = uuid.length > 0 ? uuid : Predicate.isString(value["id"]) ? value["id"].trim() : "";
  const name = Predicate.isString(value["name"]) ? value["name"].trim() : "";
  if (id.length === 0 || name.length === 0) return null;
  return { id, name };
}

const toState = (status: { readonly name: string; readonly category: string }): IssueState => ({
  category: status.category === "done" ? "closed" : "open",
  name: status.name,
});

function rawState(value: unknown): IssueState {
  if (!Predicate.isObject(value)) return toState({ name: "", category: "" });
  return toState({
    name: Predicate.isString(value["name"]) ? value["name"] : "",
    category: Predicate.isString(value["category"]) ? value["category"] : "",
  });
}

const isoFromMilliseconds = (value: unknown): string =>
  DateTime.formatIso(DateTime.makeUnsafe(Predicate.isNumber(value) ? value : 0));

const isoFromMicroseconds = (value: number): string =>
  DateTime.formatIso(DateTime.makeUnsafe(Math.trunc(value / 1000)));

const stateKey = (name: string) => name.trim().toLowerCase();

const viewerQuery = (fields: OnesIssueFieldIds) =>
  `select uid(${fields.assignee}.uuid, ${fields.assignee}.name) from issue ` +
  `where uid(${fields.assignee}) == currentUser() limit 1`;

function fromListItem(
  item: Readonly<Record<string, unknown>>,
  fields: OnesIssueFieldIds,
  origin: string,
  scope: string,
): TrackerIssueSummary {
  const key = Predicate.isString(item["uuid"]) ? item["uuid"] : "";
  const selected = item[fields.displayId];
  const displayKey = Predicate.isString(selected) && selected.trim().length > 0 ? selected : key;
  const assignee = toActor(item[fields.assignee]);
  const title = item[fields.title];
  return {
    key,
    displayKey,
    title: Predicate.isString(title) ? title : "",
    url: onesIssueUrl(origin, scope, key),
    author: toActor(item[fields.creator]),
    state: rawState(item[fields.status]),
    createdAt: isoFromMilliseconds(item[fields.createdAt]),
    updatedAt: isoFromMilliseconds(item[fields.updatedAt]),
    closedAt: null,
    assignees: assignee === null ? [] : [assignee],
    labels: [],
    commentCount: 0,
  };
}

function fromIssue(
  issue: OnesApi.OnesIssue,
  origin: string,
  scope: string,
  commentCount: number,
): TrackerIssueSummary {
  const key = issue.id;
  const assignee = toActor(issue.assignee);
  return {
    key,
    displayKey: issue.displayId.trim().length > 0 ? issue.displayId : key,
    title: issue.title,
    url: onesIssueUrl(origin, scope, key),
    author: toActor(issue.creator),
    state: toState(issue.status),
    createdAt: isoFromMicroseconds(issue.createTime),
    updatedAt: isoFromMicroseconds(issue.serverUpdateStamp),
    closedAt: null,
    assignees: assignee === null ? [] : [assignee],
    labels: [],
    commentCount,
  };
}

function toComment(comment: OnesApi.OnesComment): IssueComment {
  return {
    id: comment.id,
    author: toActor(comment.owner),
    body: comment.text,
    createdAt: isoFromMicroseconds(comment.createTime),
    url: null,
  };
}

function toStates(
  issue: OnesApi.OnesIssue,
  workflows: ReadonlyArray<OnesApi.OnesWorkflow>,
  statuses: ReadonlyArray<OnesApi.OnesIssueStatus>,
): IssueState[] {
  const current = toState(issue.status);
  const states = [current];
  const seen = new Set([stateKey(current.name)]);
  const byId = new Map(statuses.map((status) => [status.id, status]));
  for (const workflow of workflows) {
    const end = byId.get(workflow.end);
    if (end === undefined) continue;
    const key = stateKey(end.name);
    if (seen.has(key)) continue;
    seen.add(key);
    states.push(toState(end));
  }
  return states;
}

export const make: Effect.Effect<StandaloneIssueTrackerApi, never, OnesApi.OnesApi> = Effect.gen(
  function* () {
    const ones = yield* OnesApi.OnesApi;

    const fieldCache = yield* Cache.make({
      capacity: 16,
      timeToLive: Duration.minutes(10),
      lookup: (teamId: string) => ones.issueFields({ teamId }).pipe(Effect.map(findIssueFieldIds)),
    });

    const statusCache = yield* Cache.make({
      capacity: 16,
      timeToLive: Duration.minutes(10),
      lookup: (teamId: string) => ones.issueStatuses({ teamId }),
    });

    const fieldsFor = (teamId: string) => Cache.get(fieldCache, teamId);
    const statusesFor = (teamId: string) => Cache.get(statusCache, teamId);

    const currentUser = (
      teamId: string,
      fields: OnesIssueFieldIds,
      credential?: IssueTrackerCredential,
    ) =>
      ones
        .query({
          teamId,
          query: viewerQuery(fields),
          ...(credential === undefined ? {} : { credential }),
        })
        .pipe(
          Effect.map((page) => {
            const item = page.items[0];
            return item === undefined ? null : toActor(item[fields.assignee]);
          }),
        );

    const projectsFromIssues = (
      teamId: string,
      fields: OnesIssueFieldIds | null,
      credential?: IssueTrackerCredential,
    ): Effect.Effect<ReadonlyArray<OnesApi.OnesProject>> => {
      if (fields?.project === undefined) return Effect.succeed([]);
      const projectField = fields.project;
      return ones
        .query({
          teamId,
          query:
            `select uid(${projectField}.uuid, ${projectField}.name) from issue ` +
            `where v$cursor > '' order by ${fields.updatedAt} desc limit 0, 200`,
          ...(credential === undefined ? {} : { credential }),
        })
        .pipe(
          Effect.map((page) => {
            const seen = new Set<string>();
            const found: OnesApi.OnesProject[] = [];
            for (const item of page.items) {
              const project = extractProject(item[projectField]);
              if (project === null || seen.has(project.id)) continue;
              seen.add(project.id);
              found.push(project);
            }
            return found;
          }),
          Effect.orElseSucceed(() => []),
        );
    };

    const readIssue = Effect.fn("OnesIssueTracker.readIssue")(function* (
      scope: ReturnType<typeof parseScope>,
      issueId: string,
    ) {
      const issue = yield* ones.issue({ teamId: scope.teamId, issueId });
      if (scope.projectId !== undefined && issue.project?.id !== scope.projectId) {
        return yield* OnesApi.fail(
          "readIssue",
          "not-found",
          "This issue does not belong to the bound ONES project.",
        );
      }
      return issue;
    });

    const api: StandaloneIssueTrackerApi = {
      kind: OnesApi.KIND,
      capabilities: CAPABILITIES,
      standalone: DESCRIPTOR,
      parseIssueUrl: parseOnesIssueUrl,

      probeCredential: Effect.fn("OnesIssueTracker.probeCredential")(function* (credential) {
        const teams = yield* ones.teams(credential);
        const fieldsByTeam = new Map<string, OnesIssueFieldIds | null>();
        const resolveTeamFields = (teamId: string) =>
          ones.issueFields({ teamId, credential }).pipe(
            Effect.map(findIssueFieldIds),
            Effect.orElseSucceed(() => null),
            Effect.tap((resolved) =>
              Effect.sync(() => {
                fieldsByTeam.set(teamId, resolved);
              }),
            ),
          );
        const scopes = (yield* Effect.forEach(
          teams,
          (team) =>
            ones.projects({ teamId: team.id, credential }).pipe(
              Effect.catch((error) =>
                Effect.logWarning("ONES project list unavailable; falling back to ONESQL", {
                  teamId: team.id,
                  reason: error.reason,
                  detail: error.detail,
                }).pipe(Effect.as([])),
              ),
              Effect.filterOrElse(
                (listed) => listed.length > 0,
                () =>
                  resolveTeamFields(team.id).pipe(
                    Effect.flatMap((fields) => projectsFromIssues(team.id, fields, credential)),
                  ),
              ),
              Effect.map((projects) => [
                { key: team.id, name: team.name },
                ...projects.map((project) => ({
                  key: `${team.id}/${project.id}`,
                  name: `${project.name} · ${team.name}`,
                })),
              ]),
            ),
          { concurrency: 4 },
        )).flat();
        const origin = OnesApi.resolveOnesOrigin(credential.fields["domain"] ?? "");
        const workspace = origin === null ? undefined : URL.parse(origin)?.hostname;
        const team = teams[0];
        if (team === undefined) {
          return { account: "ONES", workspace, scopes };
        }
        const fields = fieldsByTeam.has(team.id)
          ? (fieldsByTeam.get(team.id) ?? null)
          : yield* resolveTeamFields(team.id);
        const viewer =
          fields === null
            ? null
            : yield* currentUser(team.id, fields, credential).pipe(
                Effect.orElseSucceed(() => null),
              );
        return { account: viewer?.login ?? "ONES", workspace, scopes };
      }),

      getViewer: Effect.fn("OnesIssueTracker.getViewer")(function* () {
        const teams = yield* ones.teams();
        const team = teams[0];
        if (team === undefined) {
          return yield* OnesApi.fail(
            "getViewer",
            "failed",
            "ONES returned no team for this account.",
          );
        }
        const fields = yield* ones
          .issueFields({ teamId: team.id })
          .pipe(Effect.map(findIssueFieldIds));
        if (fields === null) {
          return yield* OnesApi.fail(
            "getViewer",
            "failed",
            "ONES did not list the built-in issue fields for this team.",
          );
        }
        const viewer = yield* currentUser(team.id, fields).pipe(Effect.orElseSucceed(() => null));
        if (viewer === null) {
          return yield* OnesApi.fail(
            "getViewer",
            "failed",
            "ONES could not read the signed-in user.",
          );
        }
        return viewer.login;
      }),

      listIssues: Effect.fn("OnesIssueTracker.listIssues")(function* (input) {
        if (input.involvement === "mentioned") {
          return yield* OnesApi.fail(
            "listIssues",
            "failed",
            "ONES cannot list issues that mention you.",
          );
        }
        const involvement =
          input.involvement === "all"
            ? ({ involvement: "all" } as const)
            : { involvement: input.involvement, viewer: input.viewer };
        const { teamId, projectId } = parseScope(input.scope);
        const fields = yield* fieldsFor(teamId);
        if (fields === null) {
          return yield* OnesApi.fail(
            "listIssues",
            "failed",
            "ONES did not list the built-in issue fields for this team.",
          );
        }
        const statusIds =
          input.state === "all"
            ? { open: [], closed: [] }
            : yield* statusesFor(teamId).pipe(
                Effect.map((statuses) => ({
                  open: statuses
                    .filter(
                      (status) => status.category === "to_do" || status.category === "in_progress",
                    )
                    .map((status) => status.id),
                  closed: statuses
                    .filter((status) => status.category === "done")
                    .map((status) => status.id),
                })),
              );
        const built = buildIssueListQuery({
          fields,
          projectId,
          statusIds,
          state: input.state,
          involvement,
          query: input.query,
          sort: input.sort,
          limit: input.limit,
          cursor: input.cursor,
        });
        const [origin, page] = yield* Effect.all([
          ones.origin,
          ones.query({
            teamId,
            query: built.query,
            variables: built.variables,
          }),
        ]);
        return {
          items: page.items.map((item) => fromListItem(item, fields, origin, teamId)),
          nextCursor:
            page.hasNextPage && page.endCursor !== null && page.endCursor.length > 0
              ? page.endCursor
              : null,
        };
      }),

      getIssue: Effect.fn("OnesIssueTracker.getIssue")(function* (input) {
        const scope = parseScope(input.scope);
        const { teamId } = scope;
        const issue = yield* readIssue(scope, input.key);
        const [origin, page, workflows, statuses, viewer] = yield* Effect.all(
          [
            ones.origin,
            ones.comments({ teamId, issueId: input.key }).pipe(Effect.orElseSucceed(() => null)),
            ones
              .executableWorkflows({ teamId, issueId: input.key })
              .pipe(Effect.orElseSucceed(() => [])),
            statusesFor(teamId).pipe(Effect.orElseSucceed(() => [])),
            fieldsFor(teamId).pipe(
              Effect.flatMap((fields) =>
                fields === null
                  ? Effect.succeed(null)
                  : currentUser(teamId, fields).pipe(
                      Effect.map((actor) => actor?.login ?? null),
                      Effect.orElseSucceed(() => null),
                    ),
              ),
              Effect.orElseSucceed(() => null),
            ),
          ],
          { concurrency: 6 },
        );
        const comments = page?.comments.map(toComment) ?? [];
        return {
          ...fromIssue(issue, origin, teamId, comments.length),
          body: issue.descriptionText ?? "",
          viewer,
          viewerPermissions: {
            setState: workflows.length > 0,
            comment: page !== null,
            edit: false,
            labels: false,
            assignees: false,
          } satisfies IssueViewerPermissions,
          states: toStates(issue, workflows, statuses),
          comments,
          commentsCursor: page?.nextCursor ?? null,
          ...(page === null ? { commentsUnavailable: true } : {}),
          events: [],
          linkedPullRequests: [],
        };
      }),

      getComments: Effect.fn("OnesIssueTracker.getComments")(function* (input) {
        const scope = parseScope(input.scope);
        if (scope.projectId !== undefined) yield* readIssue(scope, input.key);
        const page = yield* ones.comments({ teamId: scope.teamId, issueId: input.key });
        return { comments: page.comments.map(toComment), nextCursor: page.nextCursor };
      }),

      comment: Effect.fn("OnesIssueTracker.comment")(function* (input) {
        const scope = parseScope(input.scope);
        if (scope.projectId !== undefined) yield* readIssue(scope, input.key);
        yield* ones.addComment({
          teamId: scope.teamId,
          issueId: input.key,
          body: input.body,
        });
      }),

      setState: Effect.fn("OnesIssueTracker.setState")(function* (input) {
        const scope = parseScope(input.scope);
        const { teamId } = scope;
        const issue = yield* readIssue(scope, input.key);
        const [workflows, statuses] = yield* Effect.all(
          [ones.executableWorkflows({ teamId, issueId: input.key }), statusesFor(teamId)],
          { concurrency: 3 },
        );
        const target = stateKey(input.state);
        if (stateKey(issue.status.name) === target) return;
        const byId = new Map(statuses.map((status) => [status.id, status]));
        for (const workflow of workflows) {
          const end = byId.get(workflow.end);
          if (end === undefined || stateKey(end.name) !== target) continue;
          yield* ones.executeWorkflow({
            teamId,
            issueId: input.key,
            workflowId: workflow.id,
          });
          return;
        }
        return yield* OnesApi.fail(
          "setState",
          "failed",
          `This issue's workflow has no move to "${input.state}" from "${issue.status.name}".`,
        );
      }),
    };
    return api;
  },
);
