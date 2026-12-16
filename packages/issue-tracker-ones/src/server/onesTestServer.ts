// oxlint-disable effecttsgo/node-builtin-import -- The helper binds a real loopback HTTP server so tests exercise fetch.
import * as Effect from "effect/Effect";
import * as NodeHttp from "node:http";

export interface OnesTestRequest {
  readonly method: string;
  readonly path: string;
  readonly search: string;
  readonly query: URLSearchParams;
  readonly authorization: string | undefined;
  readonly body: unknown;
}

export type OnesTestAnswer =
  | Response
  | Readonly<Record<string, unknown>>
  | ((
      request: OnesTestRequest,
    ) =>
      | Response
      | Readonly<Record<string, unknown>>
      | Promise<Response | Readonly<Record<string, unknown>>>);

export interface OnesTestServer {
  readonly origin: string;
  readonly requests: ReadonlyArray<OnesTestRequest>;
}

function parseBody(text: string): unknown {
  if (text.length === 0) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

async function resolveAnswer(answer: OnesTestAnswer, request: OnesTestRequest): Promise<Response> {
  const resolved = typeof answer === "function" ? await answer(request) : answer;
  if (resolved instanceof Response) return resolved;
  if (Object.hasOwn(resolved, "result")) return Response.json(resolved);
  return Response.json({ result: "SUCCESS", data: resolved });
}

async function writeResponse(response: NodeHttp.ServerResponse, web: Response): Promise<void> {
  response.statusCode = web.status;
  for (const [key, value] of web.headers) response.setHeader(key, value);
  response.end(Buffer.from(await web.arrayBuffer()));
}

export const startOnesTestServer = Effect.fn("onesTestServer.start")(function* (
  answers: Readonly<Record<string, OnesTestAnswer>>,
) {
  const requests: Array<OnesTestRequest> = [];

  const handle = (request: NodeHttp.IncomingMessage, response: NodeHttp.ServerResponse) => {
    void (async () => {
      try {
        const chunks: Array<Uint8Array> = [];
        for await (const chunk of request as AsyncIterable<Uint8Array>) chunks.push(chunk);
        const url = new URL(request.url ?? "/", "http://127.0.0.1");
        const seen: OnesTestRequest = {
          method: request.method ?? "GET",
          path: url.pathname,
          search: url.search,
          query: url.searchParams,
          authorization: request.headers.authorization,
          body: parseBody(Buffer.concat(chunks).toString("utf8")),
        };
        requests.push(seen);
        const fullKey = `${seen.method} ${seen.path}${seen.search}`;
        const baseKey = `${seen.method} ${seen.path}`;
        const answer = answers[fullKey] ?? answers[baseKey];
        if (answer === undefined) {
          await writeResponse(
            response,
            Response.json(
              { result: "FAIL", errorCode: "NotFound", errorMsg: "NotFound" },
              { status: 404 },
            ),
          );
          return;
        }
        await writeResponse(response, await resolveAnswer(answer, seen));
      } catch (error) {
        response.statusCode = 500;
        response.end(String(error));
      }
    })();
  };

  const { port } = yield* Effect.acquireRelease(
    Effect.callback<{ readonly server: NodeHttp.Server; readonly port: number }, never>(
      (resume) => {
        const server = NodeHttp.createServer(handle);
        const onError = (error: Error) => resume(Effect.die(error));
        server.once("error", onError);
        server.listen(0, "127.0.0.1", () => {
          server.off("error", onError);
          const address = server.address();
          if (address === null || typeof address === "string") {
            resume(Effect.die(new Error("ONES test server did not bind a TCP port.")));
            return;
          }
          resume(Effect.succeed({ server, port: address.port }));
        });
      },
    ),
    ({ server }) =>
      Effect.callback<void>((resume) => {
        server.closeAllConnections();
        server.close(() => resume(Effect.void));
      }),
  );

  return { origin: `http://127.0.0.1:${port}`, requests };
});
