"use strict";

const assert = require("node:assert/strict");
const { tokenize, findMatchingChar, findStatementEndWithTokens, findUniqueFunction, indexTopLevelDecls, getTopLevelDeclSource } = require("../js-ast.cjs");
const { DESKTOP_MAIN } = require("../resolver.cjs");

const ID = "no-telemetry";
const MARKER = "T3_NO_TELEMETRY_V2";
// Exact chunk hashes are pinned where sibling stub chunks share the same prefix (e.g. runtimeLayer-Bq7A-IVc.mjs, utils-C9Glzetk.js).
const TARGET_REGEX = /^apps\/server\/dist\/runtimeLayer-(?:bHa_wuNB|CYImUJjW|CG43C1Kr)\.mjs$/;
const ORIGINAL_HASH = "1d503f9e3a5b74035f22af9685d52180981fe222bb69c38b25f9e855771c24d1";
const KNOWN_HASHES = [];

const TARGET_SPEC = {
  pathRegex: /^apps\/server\/dist\/[^/]+\.mjs$/,
  preferredRegex: /^apps\/server\/dist\/runtimeLayer-[\w-]+\.mjs$/,
  includes: ["T3CODE_TELEMETRY_ENABLED", "AnalyticsService", "getTelemetryIdentity", "getServerOwners"],
};

function replaceInitializer(source, declaration, value) {
  const start = source.indexOf(declaration);
  assert(start >= 0 && source.lastIndexOf(declaration) === start, "Expected a unique telemetry declarator");
  return source.slice(0, start) + declaration.slice(0, declaration.indexOf("=") + 1) + value + source.slice(start + declaration.length);
}

function applyBundled(source, ctx) {
  const declarations = indexTopLevelDecls(source);
  function locate(predicate, label) {
    const matches = [...declarations.values()].filter(predicate);
    assert.equal(matches.length, 1, `Could not uniquely locate ${label}`);
    return matches[0];
  }
  function generator(declaration) {
    const name = declaration.match(/^[\w$]+\s*=\s*([\w$]+)\(\s*function\s*\*/)?.[1];
    assert(name, "Could not resolve telemetry effect generator");
    return name;
  }

  const identity = locate(d => d.includes("`getTelemetryIdentity`"), "telemetry identity effect");
  const owners = locate(d => d.includes("`getServerOwners`"), "telemetry owners effect");
  const service = locate(d => d.includes("AnalyticsService.of({record:") && d.includes("recordOwners:"), "analytics service factory");
  const make = generator(service);
  const noopService = `${make}(function*(){/* ${MARKER} */return AnalyticsService.of({record:()=>${make}(function*(){return false}),flush:${make}(function*(){}),recordOwners:()=>${make}(function*(){})});})`;
  ctx?.recordInjectedCode?.(noopService);

  // The optional enabled setting is only read inside the original service factory.
  let patched = replaceInitializer(source, identity, `${generator(identity)}(function*(){return {distinctId:null,installId:null}})`);
  patched = replaceInitializer(patched, owners, `${generator(owners)}(function*(){return []})`);
  return replaceInitializer(patched, service, noopService);
}

function apply(source, ctx) {
  if (!/\bconst\s+getTelemetryIdentity\s*=/.test(source)) return applyBundled(source, ctx);
  let patched = source;
  const tokens = tokenize(patched);

  // 1. getTelemetryIdentity
  const idIdx = patched.search(/\bconst\s+getTelemetryIdentity\s*=/);
  assert(idIdx >= 0, "Could not locate getTelemetryIdentity in runtimeLayer");
  const genMatch = patched.slice(idIdx).match(/\bconst\s+getTelemetryIdentity\s*=\s*([A-Za-z_$][\w$]*)\s*\(\s*function\s*\*\s*\(\s*\)/);
  assert(genMatch, "Could not locate generator wrapper for getTelemetryIdentity in runtimeLayer");
  const genFn = genMatch[1];
  const idEnd = findStatementEndWithTokens(patched, idIdx, tokens);
  assert(idEnd > idIdx, "Could not locate getTelemetryIdentity statement end in runtimeLayer");
  const idStub = `const getTelemetryIdentity = ${genFn}(function* () {\n\treturn {\n\t\tdistinctId: null,\n\t\tinstallId: null\n\t};\n});`;
  patched = patched.slice(0, idIdx) + idStub + patched.slice(idEnd);

  // 2. getServerOwners
  const ownIdx = patched.search(/\bconst\s+getServerOwners\s*=/);
  assert(ownIdx >= 0, "Could not locate getServerOwners in runtimeLayer");
  const ownGenMatch = patched.slice(ownIdx).match(/\bconst\s+getServerOwners\s*=\s*([A-Za-z_$][\w$]*)\s*\(\s*function\s*\*\s*\(\s*\)/);
  const ownGenFn = ownGenMatch ? ownGenMatch[1] : genFn;
  const ownEnd = findStatementEndWithTokens(patched, ownIdx);
  assert(ownEnd > ownIdx, "Could not locate getServerOwners statement end in runtimeLayer");
  const ownStub = `const getServerOwners = ${ownGenFn}(function* () {\n\treturn [];\n});`;
  patched = patched.slice(0, ownIdx) + ownStub + patched.slice(ownEnd);

  // 3. enabled: Boolean$N("T3CODE_TELEMETRY_ENABLED").pipe(...) -> withDefault(false) (handles nested parens in pipe)
  const defaultMatch = patched.match(/enabled:\s*([A-Za-z_$][\w$]*)\("T3CODE_TELEMETRY_ENABLED"\)\.pipe\(/);
  assert(defaultMatch, "Could not locate T3CODE_TELEMETRY_ENABLED default in runtimeLayer");
  const pipeStart = defaultMatch.index;
  const pipeOpenParen = pipeStart + defaultMatch[0].length - 1;
  const pipeCloseParen = findMatchingChar(patched, pipeOpenParen);
  assert(pipeCloseParen > pipeOpenParen, "Could not balance parens for T3CODE_TELEMETRY_ENABLED pipe");
  const boolVar = defaultMatch[1];
  const pipeArgs = patched.slice(pipeOpenParen + 1, pipeCloseParen);
  const withDefaultFn = pipeArgs.match(/\b(withDefault(?:\$\d+)?)\s*\(/)?.[1] || patched.match(/\b(withDefault(?:\$\d+)?)\s*\(/)?.[1];
  assert(withDefaultFn, "Could not locate withDefault helper in runtimeLayer");
  patched = patched.slice(0, pipeStart) + `enabled: ${boolVar}("T3CODE_TELEMETRY_ENABLED").pipe(${withDefaultFn}(false))` + patched.slice(pipeCloseParen + 1);

  // 4. AnalyticsService make generator declaration before effect(AnalyticsService, make$NN)
  const layerMatch = patched.match(/const\s+([A-Za-z_$][\w$]*)\s*=\s*effect\(\s*AnalyticsService\s*,\s*([A-Za-z_$][\w$]*)\s*\);/);
  assert(layerMatch, "Could not locate effect(AnalyticsService, ...) in runtimeLayer");
  const makeName = layerMatch[2];
  const makeDeclRe = new RegExp(`(?:^|[^A-Za-z0-9_$])const\\s+${makeName.replace(/\$/g, "\\$")}\\s*=`);
  const beforeLayer = patched.slice(0, layerMatch.index);
  const declMatch = makeDeclRe.exec(beforeLayer);
  assert(declMatch, `Could not locate ${makeName} declaration before AnalyticsService layer`);
  const startIdx = declMatch.index + declMatch[0].indexOf("const");
  const makeGenMatch = patched.slice(startIdx).match(/^const\s+[A-Za-z_$][\w$]*\s*=\s*([A-Za-z_$][\w$]*)\s*\(\s*function\s*\*\s*\(\s*\)/);
  const makeGenFn = makeGenMatch ? makeGenMatch[1] : genFn;
  const endIdx = findStatementEndWithTokens(patched, startIdx);
  assert(endIdx > startIdx && endIdx <= layerMatch.index, `Could not locate ${makeName} statement end before AnalyticsService layer`);

  const slice = patched.slice(startIdx, endIdx);
  assert(slice.includes("TelemetryEnvConfig"), "Unexpected AnalyticsService slice missing TelemetryEnvConfig");
  assert(!/\bexport\b/.test(slice), "Unexpected export inside AnalyticsService slice");
  const voidIdent = slice.match(/\b(void_(?:\$\d+)?)\b/)?.[1] || patched.match(/\b(void_(?:\$\d+)?)\b/)?.[1];
  assert(voidIdent, "Could not locate Effect void helper in runtimeLayer");

  const noopService = `const ${makeName} = ${makeGenFn}(function* () {
\t/* ${MARKER} */
\treturn AnalyticsService.of({
\t\trecord: () => ${voidIdent},
\t\tflush: ${voidIdent},
\t\trecordOwners: () => ${voidIdent}
\t});
});`;
  patched = patched.slice(0, startIdx) + noopService + patched.slice(endIdx);
  ctx?.recordInjectedCode?.(noopService);

  // 5. Older version readProviderLogins stub (if present)
  if (patched.includes("readProviderLogins")) {
    const rplIdx = patched.search(/\bconst\s+readProviderLogins\s*=/);
    if (rplIdx >= 0) {
      const rplEnd = findStatementEndWithTokens(patched, rplIdx);
      if (rplEnd > rplIdx) {
        const rplStub = `const readProviderLogins = () => ({});`;
        patched = patched.slice(0, rplIdx) + rplStub + patched.slice(rplEnd);
      }
    }
  }

  return patched;
}

const RELAY_MARKER = "T3_NO_TELEMETRY_RELAY_V2";
const relayPatch = {
  id: "no-telemetry-relay",
  name: "禁用 Relay OTLP 遥测追踪",
  marker: RELAY_MARKER,
  legacyMarkers: ["T3_NO_TELEMETRY_RELAY_V1"],
  targetRegex: /^apps\/server\/dist\/WorkflowStore-[\w-]+\.mjs$/,
  originalHash: "b5aaffebe930623e5d653c4572bf647b490af2e48e30315ef148ed1e64051648",
  knownHashes: [],
  targetSpec: {
    pathRegex: /^apps\/server\/dist\/[^/]+\.mjs$/,
    preferredRegex: /^apps\/server\/dist\/WorkflowStore-[\w-]+\.mjs$/,
    includes: ["isRelayTracingEnabled", "T3CODE_TELEMETRY_ENABLED"],
  },
  apply(source) {
    const declaration = getTopLevelDeclSource(source, "isRelayTracingEnabled");
    assert(declaration.includes("T3CODE_TELEMETRY_ENABLED"), "Could not locate relay tracing setting");
    return replaceInitializer(source, declaration, ` /* ${RELAY_MARKER} */ () => false`);
  },
};

const CLIENT_MARKER = "T3_NO_TELEMETRY_CLIENT_V1";
const clientPatch = {
  id: "no-telemetry-client",
  name: "禁用客户端 Axiom OTLP 追踪导出",
  marker: CLIENT_MARKER,
  legacyMarkers: [],
  targetRegex: /^apps\/server\/dist\/client\/assets\/(?:utils-(?:BRWZdN09|Bng1kvMW)|button-Dbe1jNP_)\.js$/,
  originalHash: "d7adb6748fba0bd9d850421e6564b17470b4449939d1f49253cf6b164185bd0e",
  knownHashes: [],
  targetSpec: {
    pathRegex: /^apps\/server\/dist\/client\/assets\/.*\.js$/,
    preferredRegex: /^apps\/server\/dist\/client\/assets\/utils-[\w-]+\.js$/,
    includes: ["X-Axiom-Dataset", "tracesToken", "relay-client"],
  },
  apply(source, ctx) {
    const locateFn = ctx?.findUniqueFunction
      ? (pred, label) => ctx.findUniqueFunction(pred, label)
      : (pred, label) => findUniqueFunction(source, pred, label);
    const fn = locateFn(
      (f, fnSource) => fnSource.includes("X-Axiom-Dataset") && fnSource.includes("tracesToken"),
      "Axiom OTLP exporter in client utils"
    );
    const nullMatch = fn.source.match(/if\s*\([^)]*===null\)\s*return\s*([^;]+);/);
    assert(nullMatch, "Could not parse early null-return in client telemetry exporter");
    const noopExpr = nullMatch[1];
    const replacement = `function ${fn.name}(){/* ${CLIENT_MARKER} */return ${noopExpr}}`;
    return source.slice(0, fn.start) + replacement + source.slice(fn.end);
  },
};

const UI_MARKER = "T3_NO_TELEMETRY_UI_V3";
const uiPatch = {
  id: "no-telemetry-ui",
  name: "设置页显示遥测已彻底禁用提示",
  marker: UI_MARKER,
  legacyMarkers: ["T3_NO_TELEMETRY_UI_V1", "T3_NO_TELEMETRY_UI_V2"],
  targetRegex: /^apps\/server\/dist\/client\/assets\/SettingsPanels-[\w-]+\.js$/,
  originalHash: "759a1d2d98075824480053725a98fc623d06f2bd1a213ca567e6ec87aca7fb8b",
  knownHashes: [],
  targetSpec: {
    pathRegex: /^apps\/server\/dist\/client\/assets\/.*\.js$/,
    preferredRegex: /^apps\/server\/dist\/client\/assets\/SettingsPanels-[\w-]+\.js$/,
    anyIncludes: [["including the anonymous usage data T3 Code collects.", "including the pseudonymous product usage data T3 Code collects."]],
  },
  apply(source) {
    const re = /([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*)===void 0\?([A-Za-z_$][\w$]*)\(`How we handle your data, including the anonymous usage data T3 Code collects\.`\):\3\(`How we handle your data\. \{telemetryOff\}\`,\{telemetryOff:\2\}\)/;
    const compiled = /([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*)===void 0\?([A-Za-z_$][\w$]*)\(\{\$_hash:`[^`]+`,\$_tree:`How we handle your data, including the pseudonymous product usage data T3 Code collects\.`\}\):\3\((\{\$_hash:`[^`]+`,\$_tree:\[`How we handle your data\. `,\[`telemetryOff`\]\]\}),\{telemetryOff:\2\}\)/;
    const m = source.match(re) || source.match(compiled);
    assert(m, "Could not locate privacy description anchor in SettingsPanels");
    const targetVar = m[1];
    const tFn = m[3];
    const message = m[4] || "`How we handle your data. {telemetryOff}`";
    const replacement = `/* ${UI_MARKER} */${targetVar}=(()=>{let t3Zh=/[\\u4e00-\\u9fff]/.test(${tFn}(${message},{telemetryOff:\`\`}))||(typeof document!=="undefined"&&/^zh/i.test(document.documentElement?.lang||(typeof navigator!=="undefined"?navigator.language:"")||""));return ${tFn}(${message},{telemetryOff:t3Zh?"遥测、跨工具账号读取与链路追踪已由 t3code-enhancer 彻底禁用。":"Telemetry, identity file reads, and trace exports are disabled by t3code-enhancer."})})()`;
    return source.slice(0, m.index) + replacement + source.slice(m.index + m[0].length);
  },
};

const DESKTOP_MARKER = "T3_NO_TELEMETRY_DESKTOP_V2";
const desktopPatch = {
  id: "no-telemetry-desktop",
  name: "彻底禁用桌面端遥测（环境变量与网络拦截）",
  scope: "desktop",
  marker: DESKTOP_MARKER,
  legacyMarkers: ["T3_NO_TELEMETRY_DESKTOP_V1"],
  targetRegex: DESKTOP_MAIN.pathRegex,
  originalHash: "91ee15f50460b197662ad3dc85e466fb45d98e95ed284604de7d52fcd72d60e8",
  knownHashes: [],
  targetSpec: DESKTOP_MAIN,
  apply(source, ctx) {
    const snippet = `/* ${DESKTOP_MARKER} */
(() => {
  try {
    process.env.T3CODE_TELEMETRY_ENABLED = "false";
    process.env.T3CODE_OTEL_SDK_DISABLED = "true";
    if (typeof globalThis !== "undefined") {
      const kInstalled = Symbol.for("t3code.enhancer.no_telemetry_desktop");
      if (!globalThis[kInstalled]) {
        globalThis[kInstalled] = true;
        const electron = require("electron");
        if (electron && electron.app && typeof electron.app.whenReady === "function") {
          electron.app.whenReady().then(() => {
            try {
              const session = electron.session && electron.session.defaultSession;
              if (session && session.webRequest && session.webRequest.onBeforeRequest) {
                session.webRequest.onBeforeRequest(
                  { urls: ["*://*.posthog.com/*", "*://posthog.com/*", "*://ingest.t3.codes/*", "*://*.axiom.co/*", "*://axiom.co/*", "*://*.clerk-telemetry.com/*", "*://clerk-telemetry.com/*"] },
                  (details, cb) => cb({ cancel: true })
                );
              }
            } catch {}
          }).catch(() => {});
        }
      }
    }
  } catch {}
})();\n`;

    ctx?.recordInjectedCode?.(snippet);

    let insertIdx = 0;
    if (source.startsWith("#!")) {
      const nl = source.indexOf("\n");
      insertIdx = nl >= 0 ? nl + 1 : source.length;
    }
    while (insertIdx < source.length) {
      if (source.startsWith("//", insertIdx)) {
        const nl = source.indexOf("\n", insertIdx);
        insertIdx = nl >= 0 ? nl + 1 : source.length;
        continue;
      }
      if (source.startsWith("/*", insertIdx)) {
        const close = source.indexOf("*/", insertIdx);
        insertIdx = close >= 0 ? close + 2 : source.length;
        continue;
      }
      if (/^\s/.test(source[insertIdx])) {
        insertIdx++;
        continue;
      }
      if (source.startsWith('"use strict";', insertIdx) || source.startsWith("'use strict';", insertIdx)) {
        insertIdx += 13;
        continue;
      }
      break;
    }

    return source.slice(0, insertIdx) + snippet + source.slice(insertIdx);
  },
};

module.exports = {
  id: ID,
  name: "彻底禁用遥测（禁读 .claude.json / .codex/auth.json 与 PostHog / Axiom 上报）",
  marker: MARKER,
  legacyMarkers: ["T3_NO_TELEMETRY_V1"],
  targetRegex: TARGET_REGEX,
  originalHash: ORIGINAL_HASH,
  knownHashes: KNOWN_HASHES,
  targetSpec: TARGET_SPEC,
  apply,
  relayPatch,
  clientPatch,
  uiPatch,
  desktopPatch,
};
