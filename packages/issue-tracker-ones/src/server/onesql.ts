import type { IssueListSort, IssueListState } from "@t3tools/contracts";
import type { IssueInvolvementFilter } from "@t3tools/source-control-core/server/IssueTracker";
import type * as OnesApi from "./OnesApi.ts";

export interface OnesIssueFieldIds {
  readonly title: string;
  readonly status: string;
  readonly assignee: string;
  readonly creator: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly displayId: string;
  readonly project?: string | undefined;
}

const FIELD_TYPES: ReadonlyArray<readonly [keyof OnesIssueFieldIds, string]> = [
  ["title", "name"],
  ["status", "status"],
  ["assignee", "assign"],
  ["creator", "creator"],
  ["createdAt", "create_time"],
  ["updatedAt", "update_time"],
  ["displayId", "display_id"],
  ["project", "project"],
];

const FIELD_TYPE_BY_KEY = new Map<string, string>(FIELD_TYPES.map(([key, type]) => [type, key]));

export function findIssueFieldIds(
  fields: ReadonlyArray<OnesApi.OnesIssueField>,
): OnesIssueFieldIds | null {
  const ids = new Map<string, string>();
  for (const field of fields) {
    const key = FIELD_TYPE_BY_KEY.get(field.fieldType);
    if (key !== undefined && !ids.has(key)) ids.set(key, field.id);
  }
  const title = ids.get("title");
  const status = ids.get("status");
  const assignee = ids.get("assignee");
  const creator = ids.get("creator");
  const createdAt = ids.get("createdAt");
  const updatedAt = ids.get("updatedAt");
  const displayId = ids.get("displayId");
  const project = ids.get("project");
  if (
    title === undefined ||
    status === undefined ||
    assignee === undefined ||
    creator === undefined ||
    createdAt === undefined ||
    updatedAt === undefined ||
    displayId === undefined
  ) {
    return null;
  }
  return {
    title,
    status,
    assignee,
    creator,
    createdAt,
    updatedAt,
    displayId,
    ...(project === undefined ? {} : { project }),
  };
}

export interface OnesListQueryInput {
  readonly fields: OnesIssueFieldIds;
  readonly statusIds: {
    readonly open: ReadonlyArray<string>;
    readonly closed: ReadonlyArray<string>;
  };
  readonly state: IssueListState;
  readonly projectId?: string | undefined;
  readonly involvement: Exclude<IssueInvolvementFilter, { readonly involvement: "mentioned" }>;
  readonly query?: string | undefined;
  readonly sort: IssueListSort;
  readonly limit: number;
  readonly cursor?: string | undefined;
}

function quoteStatusId(id: string): string {
  return `"${id.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

function involvementCondition(
  fields: OnesIssueFieldIds,
  involvement: OnesListQueryInput["involvement"],
): string | null {
  if (involvement.involvement === "assigned") {
    return `uid(${fields.assignee}) in (currentUser())`;
  }
  if (involvement.involvement === "authored") {
    return `uid(${fields.creator}) in (currentUser())`;
  }
  return null;
}

function stateCondition(input: OnesListQueryInput): string | null {
  if (input.state === "all") return null;
  const ids = input.state === "open" ? input.statusIds.open : input.statusIds.closed;
  const quoted = ids.length === 0 ? quoteStatusId("") : ids.map(quoteStatusId).join(", ");
  return `uid(${input.fields.status}) in (${quoted})`;
}

export function buildIssueListQuery(input: OnesListQueryInput): {
  readonly query: string;
  readonly variables: ReadonlyArray<string>;
} {
  const { fields } = input;
  const select =
    `select uuid, uid(${fields.title}), uid(${fields.creator}.uuid, ${fields.creator}.name), ` +
    `uid(${fields.assignee}.uuid, ${fields.assignee}.name), ` +
    `uid(${fields.status}.name, ${fields.status}.category), ` +
    `uid(${fields.createdAt}), uid(${fields.updatedAt}), uid(${fields.displayId}) from issue`;

  const conditions: string[] = [];
  const variables: string[] = [];
  if (input.projectId !== undefined) {
    conditions.push("project_uuid = ?");
    variables.push(input.projectId);
  }

  const involvement = involvementCondition(fields, input.involvement);
  if (involvement !== null) conditions.push(involvement);

  const state = stateCondition(input);
  if (state !== null) conditions.push(state);

  const keyword = input.query?.trim() ?? "";
  if (keyword.length > 0) {
    conditions.push(`uid(${fields.title}) ~ ?`);
    variables.push(keyword);
  }

  if (input.cursor !== undefined && input.cursor.length > 0) {
    conditions.push("v$cursor > ?");
    variables.push(input.cursor);
  } else {
    conditions.push("v$cursor > ''");
  }

  const sortField = input.sort === "created" ? fields.createdAt : fields.updatedAt;
  const query =
    `${select} where ${conditions.join(" and ")} order by ${sortField} desc ` +
    `limit 0, ${input.limit}`;
  return { query, variables };
}
