"use strict";

const CLIENT_ASSETS = /^apps\/server\/dist\/client\/assets\/[^/]+\.js$/;

// These roles are shared by the timeline, the inline diff and the file panel.
// Match declarations and the methods their consumers use, even when Rolldown
// moves them into a chunk that contains several unrelated query families.
const queries = {
  checkpointSummaries: {
    preferred: /\/(?:entities|issuePresentation)-[^/]+\.js$/,
    includes: ["checkpointSummariesAtom"],
    // 0.1.16 同一 chunk 还有 registry.get(...) 的快照读取函数；这里只要订阅用的 Hook。
    matches: (name, _source, _export, decl) => /===null\?[\w$]+:[\w$]+\.checkpointSummariesAtom\(/.test(decl(name)),
  },
  checkpointDiff: {
    preferred: /\/(?:queries|issuePresentation)-[^/]+\.js$/,
    includes: ["fromTurnCount", "toTurnCount", "ignoreWhitespace"],
    matches: (name, _source, _export, decl) => {
      const body = decl(name);
      // The DiffPanel component mentions the same fields; only the hook calls the queries.
      return body.includes("fromTurnCount") && body.includes("toTurnCount") && body.includes("ignoreWhitespace") &&
        body.includes(".turnDiff(");
    },
  },
  turnFileSummary: {
    preferred: /\/diffRendering-[^/]+\.js$/,
    includes: ["rootFiles:", "filesTotal"],
    matches: (name, _source, _export, decl) => {
      const body = decl(name);
      return body.includes("rootFiles:") && body.includes(".files") && body.includes("repositories:") && body.includes("totals:");
    },
  },
  parseCheckpointDiff: {
    preferred: /\/diffRendering-[^/]+\.js$/,
    includes: ["diff-panel", "cacheKeyPrefix"],
    matches: (name, _source, _export, decl) => {
      const body = decl(name);
      return body.includes("diff-panel") && body.includes("cacheKeyPrefix");
    },
  },
  reviewQueries: {
    preferred: /\/(?:useOpenLink|issuePresentation)-[^/]+\.js$/,
    includes: ["environment-data:review:diff-preview"],
    matches: (name, _source, _export, decl) => {
      const body = decl(name);
      const factory = body.match(/=\s*([\w$]+)\(/)?.[1];
      const implementation = factory ? decl(factory) : body;
      return implementation.includes("diffPreview:") && implementation.includes("environment-data:review:diff-preview");
    },
  },
  useQuery: {
    preferred: /\/(?:query|issuePresentation)-[^/]+\.js$/,
    includes: ["dataUpdatedAt:", "isPending:"],
    matches: (name, _source, _export, decl) => {
      const body = decl(name);
      return body.includes("dataUpdatedAt:") && body.includes("isPending:");
    },
  },
  stableCallback: {
    preferred: /\/(?:useStableCallback|diffRendering)-[^/]+\.js$/,
    // A bundled library ships the same shape; take the copy the host chunk already imports.
    preferImported: true,
    includes: ["useInsertionEffect"],
    matches: (name, _source, _export, decl) => {
      const body = decl(name);
      return body.length < 600 && body.includes("useInsertionEffect") &&
        /\(\.\.\.[\w$]+\)=>(?:\{let [\w$]+=[\w$]+;return )?[\w$]+\.current\(\.\.\./.test(body);
    },
  },
  gitQueries: {
    preferred: /\/(?:vcs|issuePresentation)-[^/]+\.js$/,
    includes: ["refreshStatus"],
    matches: (name, source, _export, decl) => {
      const body = decl(name);
      return body.includes("status:") && (body.includes("refreshStatus:") || source.includes(`${name}.refreshStatus`));
    },
  },
  diffPanelStore: {
    preferred: /\/(?:diffPanelStore|issuePresentation|collapsible)-[^/]+\.js$/,
    includes: ["selectGitScope", "selectToolCall", "selectTurn"],
    matches: (name, _source, _export, decl) => {
      const body = decl(name);
      return body.includes("selectGitScope:") && body.includes("selectToolCall:") && body.includes("selectTurn:");
    },
  },
  rightPanelStore: {
    preferred: /\/(?:rightPanelStore|issuePresentation|collapsible)-[^/]+\.js$/,
    includes: ["pendingMaximizeThreadKey"],
    matches: (name, _source, _export, decl) => {
      const body = decl(name);
      return body.includes("pendingMaximizeThreadKey") && body.includes("requestMaximize:") && body.includes("open:");
    },
  },
};

function ensureHostQuery(ctx, role, alias) {
  const { preferred, preferImported, includes, matches } = queries[role];
  return ctx.ensureChunkImport({ pathRegex: CLIENT_ASSETS, preferredRegex: preferred, preferImported, includes }, matches, alias, role);
}

module.exports = { ensureHostQuery };
