/**
 * ONES' OpenAPI: the team-scoped v2 endpoints and the v3alpha ONESQL query endpoint, signed with
 * the API key saved beside the domain. ONES writes its refusals for people, so they pass through.
 */
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import * as UrlParams from "effect/http/UrlParams";
import { IssueTrackerKind } from "@t3tools/contracts";
import {
  IssueTrackerError,
  type IssueTrackerCredential,
} from "@t3tools/source-control-core/server/IssueTracker";
import * as IssueTrackerHost from "@t3tools/source-control-core/server/IssueTrackerHost";

export const KIND = IssueTrackerKind.make("ones");
const REQUEST_TIMEOUT = "30 seconds";

const Team = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
});
export type OnesTeam = typeof Team.Type;

const Project = Schema.Struct({ id: Schema.String, name: Schema.String });
export type OnesProject = typeof Project.Type;

const IssueField = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  fieldType: Schema.String,
});
export type OnesIssueField = typeof IssueField.Type;

const IssueStatus = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  category: Schema.String,
});
export type OnesIssueStatus = typeof IssueStatus.Type;

const UserRef = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
});

const Comment = Schema.Struct({
  id: Schema.String,
  owner: Schema.NullOr(UserRef),
  text: Schema.String,
  createTime: Schema.Number,
});
export type OnesComment = typeof Comment.Type;

export interface OnesCommentsPage {
  readonly comments: ReadonlyArray<OnesComment>;
  readonly nextCursor: string | null;
}

const Workflow = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  start: Schema.String,
  end: Schema.String,
});
export type OnesWorkflow = typeof Workflow.Type;

export interface OnesQueryPage {
  readonly items: ReadonlyArray<Readonly<Record<string, unknown>>>;
  readonly hasNextPage: boolean;
  readonly endCursor: string | null;
}

const Issue = Schema.Struct({
  id: Schema.String,
  displayId: Schema.String,
  title: Schema.String,
  descriptionText: Schema.optional(Schema.String),
  project: Schema.optionalKey(Schema.NullOr(Project)),
  createTime: Schema.Number,
  serverUpdateStamp: Schema.Number,
  status: IssueStatus,
  creator: Schema.NullOr(UserRef),
  assignee: Schema.NullOr(UserRef),
});
export type OnesIssue = typeof Issue.Type;

const PageInfo = Schema.Struct({
  hasNextPage: Schema.optional(Schema.Boolean),
  endCursor: Schema.optional(Schema.NullOr(Schema.String)),
});

const ProjectsPagination = Schema.Struct({
  hasMore: Schema.optional(Schema.Boolean),
  cursor: Schema.optional(Schema.NullOr(Schema.String)),
});

const ProjectsPage = Schema.Struct({
  list: Schema.optional(Schema.NullOr(Schema.Array(Project))),
  projects: Schema.optional(Schema.NullOr(Schema.Array(Project))),
  pageInfo: Schema.optional(Schema.NullOr(PageInfo)),
  pagination: Schema.optional(Schema.NullOr(ProjectsPagination)),
  cursor: Schema.optional(Schema.NullOr(Schema.String)),
});

const OnesqlPageInfo = Schema.Struct({
  has_next_page: Schema.optional(Schema.Boolean),
  end_cursor: Schema.optional(Schema.NullOr(Schema.String)),
});

const Envelope = Schema.Struct({
  result: Schema.optional(Schema.NullOr(Schema.String)),
  data: Schema.optional(Schema.Unknown),
  errorCode: Schema.optional(Schema.NullOr(Schema.String)),
  errorMsg: Schema.optional(Schema.NullOr(Schema.String)),
  error_code: Schema.optional(Schema.NullOr(Schema.String)),
  error_msg: Schema.optional(Schema.NullOr(Schema.String)),
});
type Envelope = typeof Envelope.Type;

const decodeErrorBody = Schema.decodeUnknownOption(Schema.fromJsonString(Envelope));

function messageOf(envelope: Envelope): string | undefined {
  for (const candidate of [envelope.errorMsg, envelope.error_msg]) {
    const text = candidate?.trim();
    if (text !== undefined && text.length > 0) return text;
  }
  return undefined;
}

export const fail = (
  operation: string,
  reason: IssueTrackerError["reason"],
  detail: string,
  extra: { readonly retryAt?: number | undefined; readonly cause?: unknown } = {},
) =>
  new IssueTrackerError({
    tracker: KIND,
    operation,
    reason,
    detail,
    ...(extra.retryAt === undefined ? {} : { retryAt: extra.retryAt }),
    ...(extra.cause === undefined ? {} : { cause: extra.cause }),
  });

export function resolveOnesOrigin(domain: string): string | null {
  const trimmed = domain.trim().replace(/\/+$/u, "");
  if (trimmed.length === 0) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//iu.test(trimmed) ? trimmed : `https://${trimmed}`;
  const authority = withScheme.slice(withScheme.indexOf("://") + 3);
  if (/[/?#\s]/u.test(authority)) return null;
  const url = URL.parse(withScheme);
  if (url === null || (url.protocol !== "http:" && url.protocol !== "https:")) return null;
  return url.origin;
}

interface OnesSite {
  readonly origin: string;
  readonly token: string;
}

const toSite = (operation: string, credential: IssueTrackerCredential) => {
  const origin = resolveOnesOrigin(credential.fields["domain"] ?? "");
  if (origin === null) {
    return Effect.fail(
      fail(operation, "unauthenticated", "Enter the ONES domain as ones.example.com."),
    );
  }
  return Effect.succeed<OnesSite>({ origin, token: credential.token });
};

function retryAt(value: string | undefined, now: number): number | undefined {
  const seconds = /^\d+$/u.test(value?.trim() ?? "") ? Number(value) : Number.NaN;
  return Number.isSafeInteger(seconds) ? now + seconds * 1_000 : undefined;
}

type Query = Readonly<Record<string, string | number | undefined>>;

export class OnesApi extends Context.Service<
  OnesApi,
  {
    readonly origin: Effect.Effect<string, IssueTrackerError>;
    readonly teams: (
      credential?: IssueTrackerCredential,
    ) => Effect.Effect<ReadonlyArray<OnesTeam>, IssueTrackerError>;
    readonly projects: (input: {
      readonly teamId: string;
      readonly credential?: IssueTrackerCredential;
    }) => Effect.Effect<ReadonlyArray<OnesProject>, IssueTrackerError>;
    readonly issueFields: (input: {
      readonly teamId: string;
      readonly credential?: IssueTrackerCredential;
    }) => Effect.Effect<ReadonlyArray<OnesIssueField>, IssueTrackerError>;
    readonly issueStatuses: (input: {
      readonly teamId: string;
    }) => Effect.Effect<ReadonlyArray<OnesIssueStatus>, IssueTrackerError>;
    readonly query: (input: {
      readonly teamId: string;
      readonly query: string;
      readonly variables?: ReadonlyArray<string>;
      readonly credential?: IssueTrackerCredential;
    }) => Effect.Effect<OnesQueryPage, IssueTrackerError>;
    readonly issue: (input: {
      readonly teamId: string;
      readonly issueId: string;
    }) => Effect.Effect<OnesIssue, IssueTrackerError>;
    readonly comments: (input: {
      readonly teamId: string;
      readonly issueId: string;
    }) => Effect.Effect<OnesCommentsPage, IssueTrackerError>;
    readonly addComment: (input: {
      readonly teamId: string;
      readonly issueId: string;
      readonly body: string;
    }) => Effect.Effect<void, IssueTrackerError>;
    readonly executableWorkflows: (input: {
      readonly teamId: string;
      readonly issueId: string;
    }) => Effect.Effect<ReadonlyArray<OnesWorkflow>, IssueTrackerError>;
    readonly executeWorkflow: (input: {
      readonly teamId: string;
      readonly issueId: string;
      readonly workflowId: string;
    }) => Effect.Effect<void, IssueTrackerError>;
  }
>()("@t3tools/issue-tracker-ones/server/OnesApi") {}

export const make = Effect.gen(function* () {
  const httpClient = yield* HttpClient.HttpClient;
  const host = yield* IssueTrackerHost.IssueTrackerHost;

  const storedSite = (operation: string) =>
    host.credentials.get(KIND).pipe(
      Effect.flatMap(
        Effect.fromOption(() =>
          fail(operation, "unauthenticated", "ONES is not connected on this server."),
        ),
      ),
      Effect.flatMap((credential) => toSite(operation, credential)),
    );

  const refusal = Effect.fn("OnesApi.refusal")(function* (
    operation: string,
    response: HttpClientResponse.HttpClientResponse,
  ): Effect.fn.Return<never, IssueTrackerError> {
    const now = yield* Clock.currentTimeMillis;
    const body = yield* response.text.pipe(Effect.orElseSucceed(() => ""));
    const said = Option.match(decodeErrorBody(body), {
      onNone: () => undefined,
      onSome: (envelope) => messageOf(envelope),
    });
    if (response.status === 401) {
      return yield* fail(operation, "unauthenticated", "ONES rejected the API key.");
    }
    if (response.status === 403) {
      return yield* fail(
        operation,
        "failed",
        said ?? "This ONES account is not allowed to do that.",
      );
    }
    if (response.status === 404) {
      return yield* fail(
        operation,
        "not-found",
        said ?? "ONES has no issue by that id, or this account cannot see it.",
      );
    }
    if (response.status === 429) {
      return yield* fail(operation, "rate-limited", "ONES rate limit was reached.", {
        retryAt: retryAt(response.headers["retry-after"], now),
      });
    }
    return yield* fail(operation, "failed", said ?? `ONES returned HTTP ${response.status}.`);
  });

  const send = Effect.fn("OnesApi.send")(function* <S extends Schema.Top>(
    operation: string,
    schema: S,
    request: {
      readonly method: "GET" | "POST";
      readonly path: string;
      readonly query?: Query;
      readonly body?: unknown;
      readonly credential?: IssueTrackerCredential | undefined;
    },
  ): Effect.fn.Return<S["Type"], IssueTrackerError, S["DecodingServices"]> {
    yield* Effect.annotateCurrentSpan({ "ones.operation": operation });
    const site =
      request.credential === undefined
        ? yield* storedSite(operation)
        : yield* toSite(operation, request.credential);
    const search = request.query === undefined ? "" : UrlParams.toString(request.query);
    const base = HttpClientRequest.make(request.method)(
      `${site.origin}${request.path}${search.length === 0 ? "" : `?${search}`}`,
    ).pipe(HttpClientRequest.acceptJson, HttpClientRequest.bearerToken(site.token));
    const unreachable = (cause: unknown) =>
      fail(operation, "failed", "ONES could not be reached.", { cause });
    const undecodable = (cause: unknown) =>
      fail(operation, "failed", "ONES returned a response this version cannot read.", { cause });
    // The deadline covers the body too: a host can send its headers and then stall.
    return yield* Effect.gen(function* () {
      const response = yield* httpClient
        .execute(
          request.body === undefined
            ? base
            : base.pipe(HttpClientRequest.bodyJsonUnsafe(request.body)),
        )
        .pipe(Effect.mapError(unreachable));
      if (response.status < 200 || response.status >= 300) {
        return yield* refusal(operation, response);
      }
      if (response.status === 204) return undefined as S["Type"];
      const envelope = yield* HttpClientResponse.schemaBodyJson(Envelope)(response).pipe(
        Effect.mapError(undecodable),
      );
      if (envelope.result === "FAIL") {
        return yield* fail(
          operation,
          "failed",
          messageOf(envelope) ?? "ONES rejected the request.",
        );
      }
      return yield* Schema.decodeUnknownEffect(schema)(envelope.data).pipe(
        Effect.mapError(undecodable),
      );
    }).pipe(
      Effect.timeout(REQUEST_TIMEOUT),
      Effect.mapError((error) => (Cause.isTimeoutError(error) ? unreachable(error) : error)),
    );
  });

  const pagedById = Effect.fn("OnesApi.pagedById")(function* <A extends { readonly id: string }>(
    read: (
      cursor: string | undefined,
    ) => Effect.Effect<
      { readonly list: ReadonlyArray<A>; readonly pageInfo: typeof PageInfo.Type },
      IssueTrackerError
    >,
  ) {
    const items: A[] = [];
    const seen = new Set<string>();
    const seenCursors = new Set<string>();
    let cursor: string | undefined = undefined;
    while (true) {
      const page: {
        readonly list: ReadonlyArray<A>;
        readonly pageInfo: typeof PageInfo.Type;
      } = yield* read(cursor);
      for (const item of page.list) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        items.push(item);
      }
      const next: string | null | undefined = page.pageInfo.endCursor;
      if (page.pageInfo.hasNextPage !== true || typeof next !== "string" || next.length === 0) {
        return items;
      }
      if (seenCursors.has(next)) return items;
      seenCursors.add(next);
      cursor = next;
    }
  });

  const teams: OnesApi["Service"]["teams"] = (credential) =>
    send("teams", Schema.Struct({ teams: Schema.Array(Team) }), {
      method: "GET",
      path: "/openapi/v2/account/teams",
      credential,
    }).pipe(Effect.map((page) => page.teams));

  const projects: OnesApi["Service"]["projects"] = (input) =>
    pagedById((cursor) =>
      send("projects", ProjectsPage, {
        method: "GET",
        path: "/openapi/v2/project/projects",
        query: {
          teamID: input.teamId,
          limit: 100,
          ...(cursor === undefined ? {} : { cursor }),
        },
        credential: input.credential,
      }).pipe(
        Effect.map((page) => ({
          list: page.list ?? page.projects ?? [],
          pageInfo:
            page.pageInfo ??
            (page.pagination != null
              ? {
                  hasNextPage: page.pagination.hasMore === true,
                  endCursor: page.pagination.cursor ?? null,
                }
              : typeof page.cursor === "string" && page.cursor.length > 0
                ? { hasNextPage: true, endCursor: page.cursor }
                : { hasNextPage: false, endCursor: null }),
        })),
      ),
    );

  const issueFields: OnesApi["Service"]["issueFields"] = (input) =>
    pagedById((cursor) =>
      send("issueFields", Schema.Struct({ list: Schema.Array(IssueField), pageInfo: PageInfo }), {
        method: "GET",
        path: "/openapi/v2/project/searchIssueFields",
        query: {
          teamID: input.teamId,
          limit: 500,
          ...(cursor === undefined ? {} : { cursor }),
        },
        credential: input.credential,
      }),
    );

  const issueStatuses: OnesApi["Service"]["issueStatuses"] = (input) =>
    pagedById((cursor) =>
      send(
        "issueStatuses",
        Schema.Struct({ list: Schema.Array(IssueStatus), pageInfo: PageInfo }),
        {
          method: "GET",
          path: "/openapi/v2/project/issueStatuses",
          query: {
            teamID: input.teamId,
            limit: 100,
            ...(cursor === undefined ? {} : { cursor }),
          },
        },
      ),
    );

  const query: OnesApi["Service"]["query"] = (input) =>
    send(
      "query",
      Schema.Struct({
        data: Schema.Array(Schema.Struct({ item: Schema.Record(Schema.String, Schema.Unknown) })),
        page_info: Schema.optional(OnesqlPageInfo),
      }),
      {
        method: "POST",
        path: "/openapi/v3alpha/onesql/query",
        query: { teamID: input.teamId },
        body: { query: input.query, variables: input.variables ?? [] },
        credential: input.credential,
      },
    ).pipe(
      Effect.map((page) => ({
        items: page.data.map((entry) => entry.item),
        hasNextPage: page.page_info?.has_next_page === true,
        endCursor:
          typeof page.page_info?.end_cursor === "string" ? page.page_info.end_cursor : null,
      })),
    );

  const issue: OnesApi["Service"]["issue"] = (input) =>
    send("issue", Issue, {
      method: "GET",
      path: `/openapi/v2/project/issues/${encodeURIComponent(input.issueId)}`,
      query: { teamID: input.teamId },
    });

  const comments: OnesApi["Service"]["comments"] = (input) =>
    send("comments", Schema.Array(Comment), {
      method: "GET",
      path: `/openapi/v2/project/issues/${encodeURIComponent(input.issueId)}/comments`,
      query: { teamID: input.teamId },
    }).pipe(Effect.map((list) => ({ comments: list, nextCursor: null })));

  const addComment: OnesApi["Service"]["addComment"] = (input) =>
    send("addComment", Schema.Unknown, {
      method: "POST",
      path: `/openapi/v2/project/issues/${encodeURIComponent(input.issueId)}/comments`,
      query: { teamID: input.teamId },
      body: { text: input.body },
    }).pipe(Effect.asVoid);

  const executableWorkflows: OnesApi["Service"]["executableWorkflows"] = (input) =>
    send("executableWorkflows", Schema.Array(Workflow), {
      method: "GET",
      path: `/openapi/v2/project/issues/${encodeURIComponent(input.issueId)}`,
      query: { teamID: input.teamId, action: "executableWorkflow" },
    });

  const executeWorkflow: OnesApi["Service"]["executeWorkflow"] = (input) =>
    send("executeWorkflow", Schema.Unknown, {
      method: "POST",
      path: `/openapi/v2/project/issues/${encodeURIComponent(input.issueId)}`,
      query: { teamID: input.teamId, action: "executeWorkflow" },
      body: { id: input.workflowId },
    }).pipe(Effect.asVoid);

  return OnesApi.of({
    origin: storedSite("origin").pipe(Effect.map((site) => site.origin)),
    teams,
    projects,
    issueFields,
    issueStatuses,
    query,
    issue,
    comments,
    addComment,
    executableWorkflows,
    executeWorkflow,
  });
});

export const layer = Layer.effect(OnesApi, make);
