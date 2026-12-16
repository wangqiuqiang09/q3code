"use strict";

const assert = require("node:assert/strict");
const { ensureHostQuery } = require("../host-queries.cjs");
const { loadRuntimeExports, mountRuntime } = require("../runtime-loader.cjs");
const { THREAD_TIMELINE } = require("../resolver.cjs");
const { tokenize, findEnclosingFunction } = require("../js-ast.cjs");

const ID = "timeline-collapse";
const NAME = "收起上级联动收起下级 + 一级工具列表平铺展开 + 同文件折叠与整轮改动汇总";
const MARKER = "T3_TIMELINE_CASCADE_V13";
const LEGACY_MARKERS = Array.from({ length: 12 }, (_, index) => "T3_TIMELINE_CASCADE_V" + (index + 1));
const ORIGINAL_HASH = "79e12919c9bc0ff2e99b34df8d49267694a1b4a560ca7ec3bb82a53eaddc2549";
const KNOWN_HASHES = [];
const TARGET_SPEC = { ...THREAD_TIMELINE, includes: ["Tool calls", "turn-fold:", "attempt-fold:"] };

const {
  disclosureIds,
  resetHiddenDisclosures,
  updateDisclosure,
  t3NormFilePath,
  t3ExtractWorkEntryPaths,
  t3GetFoldableFileInfo,
  t3FormatReadRanges,
  t3AggregateEditStats,
  groupSameFileEntries,
} = loadRuntimeExports("timeline-ui");

function apply(source, ctx) {
  assert(ctx && typeof ctx.addRuntimeAsset === "function", "timeline-collapse requires PatchContext with addRuntimeAsset");
  const tokens = ctx.getTokens ? ctx.getTokens() : tokenize(source);
  const reactBindings = ctx.resolveReactBindings?.() || {};
  const jsxVar = reactBindings.jsx;
  const reactVar = reactBindings.react;
  assert(reactVar && jsxVar, "Could not resolve React/JSX bindings for timeline-collapse");

  // 1. Tool group component
  const tcPos = source.indexOf("Tool calls");
  assert(tcPos >= 0, "Could not locate Tool calls anchor");
  const tgFn = findEnclosingFunction(source, tcPos, tokens);
  assert(tgFn && tgFn.name, "Could not locate tool group component function");
  const toolGroupVar = tgFn.name;
  const tgSrc = tgFn.source;

  const timelineCtx = tgSrc.match(/\(0,[A-Za-z_$][\w$]*\.use\)\(([A-Za-z_$][\w$]*)\)/)?.[1];
  assert(timelineCtx, "Could not resolve timelineCtx from tool group");
  const useI18n = tgSrc.match(/=([A-Za-z_$][\w$]*)\(\)/)?.[1];
  assert(useI18n, "Could not resolve useI18n from tool group");
  const viewedImagesHook = tgSrc.match(/=([A-Za-z_$][\w$]*)\([A-Za-z_$][\w$]*\),/)?.[1];
  assert(viewedImagesHook, "Could not resolve viewedImagesHook from tool group");
  const workGroupCtx = tgSrc.match(/\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{value:/)?.[1];
  assert(workGroupCtx, "Could not resolve workGroupCtx from tool group");
  const toolGroupContainer = tgSrc.match(/\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{children:\(0,/)?.[1];
  assert(toolGroupContainer, "Could not resolve toolGroupContainer from tool group");
  const workEntryRow = tgSrc.match(/\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{workEntry:/)?.[1];
  assert(workEntryRow, "Could not resolve workEntryRow from tool group");

  // 2. WorkEntryRow inner elements
  let thSrc = "";
  const thMatch = source.match(/function\s+([A-Za-z_$][\w$]*)\([A-Za-z_$][\w$]*\)\{[^}]*workEntry:[A-Za-z_$][\w$]*,workspaceRoot:[A-Za-z_$][\w$]*/);
  if (thMatch) {
    const thFn = findEnclosingFunction(source, thMatch.index + 10, tokens);
    if (thFn) thSrc = thFn.source;
  }

  const WorkRow = thSrc.match(/\(0,[A-Za-z_$][\w$]*\.jsxs?\)\(([A-Za-z_$][\w$]*),\{[^}]*"data-v2-item-type":/)?.[1]
    || source.match(/\(0,[A-Za-z_$][\w$]*\.jsxs?\)\(([A-Za-z_$][\w$]*),\{[^}]*"data-v2-item-type":/)?.[1];
  assert(WorkRow, "Could not resolve WorkRow");

  const WorkIcon = thSrc.match(/\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{[^}]*fallbackName:/)?.[1]
    || source.match(/\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{[^}]*fallbackName:/)?.[1];
  assert(WorkIcon, "Could not resolve WorkIcon");

  const ChevronRight = thSrc.match(/\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{[^}]*rotate-90/)?.[1]
    || source.match(/\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{[^}]*rotate-90/)?.[1];
  assert(ChevronRight, "Could not resolve ChevronRight");

  const Timestamp = thSrc.match(/\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{[^}]*timestampFormat:/)?.[1]
    || source.match(/\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{[^}]*timestampFormat:/)?.[1];
  assert(Timestamp, "Could not resolve Timestamp");

  // 3. Cross-chunk semantic resolution / structural fallbacks
  let resolveRelPath = null;
  if (ctx?.asar && ctx?.resolveImportedAlias) {
    try {
      resolveRelPath = ctx.resolveImportedAlias(/\.\/ChatMarkdown/, (l, t, e, decl) => decl(l)?.includes("toLowerCase():"), "resolveRelPath").local;
    } catch {}
  }
  if (!resolveRelPath) {
    resolveRelPath = source.match(/([A-Za-z_$][\w$]*)\([^,)]*\.(?:filePath|path)\s*,\s*[^,)]*\.workspaceRoot\)/)?.[1];
  }
  assert(resolveRelPath, "Could not resolve resolveRelPath (Ur)");

  let getAction = null;
  if (ctx?.asar && ctx?.resolveImportedAlias) {
    try {
      getAction = ctx.resolveImportedAlias(
        (spec, _key, text) => /^\.\/[^/]+\.js$/.test(spec) && Boolean(text?.includes(".action??=")),
        (l, t, e, decl) => decl(l)?.includes(".action??="),
        "getAction"
      ).local;
    } catch {}
  }
  if (!getAction) {
    getAction = source.match(/let\s+([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*)\([A-Za-z_$][\w$]*\);if\(\1===["\x27\x60]code-search["\x27\x60]/)?.[2];
  }
  assert(getAction, "Could not resolve getAction (Dn)");

  let isEntryFailed = null;
  if (ctx?.asar && ctx?.resolveImportedAlias) {
    try {
      isEntryFailed = ctx.resolveImportedAlias(
        (spec, _key, text) => /^\.\/[^/]+\.js$/.test(spec) && Boolean(text?.includes(".displayFailure??=")),
        (l, t, e, decl) => decl(l)?.includes(".displayFailure??="),
        "isEntryFailed"
      ).local;
    } catch {}
  }
  if (!isEntryFailed) {
    isEntryFailed = source.match(/hasFailure:[^&]*&&\s*([A-Za-z_$][\w$]*)\(/)?.[1];
  }
  assert(isEntryFailed, "Could not resolve isEntryFailed (Ln)");

  let extractPaths = null;
  if (ctx?.asar && ctx?.resolveImportedAlias) {
    try {
      extractPaths = ctx.resolveImportedAlias(
        (spec, _key, text) => /^\.\/[^/]+\.js$/.test(spec) && Boolean(text?.includes("new Set,0)")),
        (l, t, e, decl) => decl(l)?.includes("new Set,0)"),
        "extractPaths"
      ).local;
    } catch {}
  }
  if (!extractPaths) {
    extractPaths = source.match(/([A-Za-z_$][\w$]*)\(\{\s*input\s*:/)?.[1];
  }
  assert(extractPaths, "Could not resolve extractPaths (Wn)");

  let extractReadDetailPath = null;
  if (ctx?.asar && ctx?.resolveImportedAlias) {
    try {
      extractReadDetailPath = ctx.resolveImportedAlias(
        (spec, _key, text) => /^\.\/[^/]+\.js$/.test(spec) && Boolean(text?.includes("viewedImagePath")),
        (l, t, e, decl) => decl(l)?.includes("viewedImagePath"),
        "extractReadDetailPath"
      ).local;
    } catch {}
  }
  if (!extractReadDetailPath) {
    extractReadDetailPath = source.match(/let\s+[A-Za-z_$][\w$]*=([A-Za-z_$][\w$]*)\([A-Za-z_$][\w$]*\),\s*[A-Za-z_$][\w$]*=[A-Za-z_$][\w$]*\.structuredPayload/)?.[1];
  }
  assert(extractReadDetailPath, "Could not resolve extractReadDetailPath (Mn)");

  // 4. Disclosure callback block.
  // 0.1.15+ (memo era): each handler is wrapped in a React Compiler memo cache ternary and
  // separately bound (`let gn=hn,...`). Match the three inner handlers independently, then the
  // final bindings. Pre-0.1.15 kept as one contiguous block (shortHandlers / handlersPattern).
  const W = "[A-Za-z_$][\\w$]*";
  const memoToggle = (kind, idRef) => new RegExp(
    `(${W})=(${W})=>\\{(${W})\\(\`` + kind + `:\\$\\{\\${idRef}\\}\`\\),(${W})\\((${W})=>\\{let (${W})=new Set\\(\\5\\);return \\6\\.has\\(\\${idRef}\\)\\?\\6\\.delete\\(\\${idRef}\\):\\6\\.add\\(\\${idRef}\\),\\6\\}\\)\\}`
  );
  const modernEra = (() => {
    const tf = source.match(memoToggle("turn-fold", 2));
    if (!tf) return null;
    const af = source.match(memoToggle("attempt-fold", 2));
    if (!af) return null;
    const wf = source.match(new RegExp(
      // groups: 1=var, 2=id, 3=rowId, 4=toggle, 5=setter, 6=setParam, 7=newSet
      `(${W})=\\((${W}),(${W})\\)=>\\{(${W})\\(\\3,!0\\),(${W})\\((${W})=>\\{let (${W})=new Set\\(\\6\\);return \\7\\.has\\(\\2\\)\\?\\7\\.delete\\(\\2\\):\\7\\.add\\(\\2\\),\\7\\}\\)\\}`
    ));
    if (!wf) return null;
    // Final bindings (`let gn=hn,...`). Only these are renamed; the host memo blocks stay intact.
    const finals = [tf, wf, af].map((m) => {
      const found = [...source.matchAll(new RegExp(`let (${W})=${m[1].replaceAll("$", "\\$")}(?=[,;])`, "g"))];
      return found.length === 1 ? found[0] : null;
    });
    if (finals.some((m) => !m)) return null;
    return { tf, wf, af, finals };
  })();
  const handlersPattern = /let\s+([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*),([A-Za-z_$][\w$]*);.*?turn-fold:\$\{.*?([A-Za-z_$][\w$]*)\([A-Za-z_$][\w$]*=>\{let\s+[A-Za-z_$][\w$]*=new Set.*?;let\s+([A-Za-z_$][\w$]*)=\3,([A-Za-z_$][\w$]*);.*?\1\([A-Za-z_$][\w$]*,([A-Za-z_$][\w$]*)\.has\(.*?([A-Za-z_$][\w$]*)\([A-Za-z_$][\w$]*=>\{let\s+[A-Za-z_$][\w$]*=new Set.*?;let\s+([A-Za-z_$][\w$]*)=\6,([A-Za-z_$][\w$]*);.*?attempt-fold:\$\{.*?([A-Za-z_$][\w$]*)\([A-Za-z_$][\w$]*=>\{let\s+[A-Za-z_$][\w$]*=new Set.*?;let\s+([A-Za-z_$][\w$]*)=\10,([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*)\?\.runId/;
  const shortHandlers = /,([\w$]+)=([\w$]+)=>\{([\w$]+)\(`turn-fold:\$\{\2\}`\),([\w$]+)\([\w$]+=>\{let [\w$]+=new Set\([\w$]+\);return [\w$]+\.has\(\2\)\?[\w$]+\.delete\(\2\):[\w$]+\.add\(\2\),[\w$]+\}\)\},([\w$]+)=\(([\w$]+),([\w$]+)\)=>\{\3\(\7,!0\),([\w$]+)\([\w$]+=>\{let [\w$]+=new Set\([\w$]+\);return [\w$]+\.has\(\6\)\?[\w$]+\.delete\(\6\):[\w$]+\.add\(\6\),[\w$]+\}\)\},([\w$]+)=([\w$]+)=>\{\3\(`attempt-fold:\$\{\10\}`\),([\w$]+)\([\w$]+=>\{let [\w$]+=new Set\([\w$]+\);return [\w$]+\.has\(\10\)\?[\w$]+\.delete\(\10\):[\w$]+\.add\(\10\),[\w$]+\}\)\}(?=,[\w$]+=)/;
  const modernHandlers = source.match(shortHandlers);
  const hMatch = modernHandlers || source.match(handlersPattern);
  assert(modernEra || hMatch, "Could not locate disclosure handlers block");
  // Canonical roles: mn=toggleFold(key,rowId?), Ot=setter(turn), gn=handler(turn),
  // At=workGroups set, jt=setter(work), vn=handler(work), Pt=setter(attempt), bn=handler(attempt),
  // xn/F = current run id source (pre-memo only).
  let mn, pn, Ot, gn, At, jt, vn, Pt, bn, xn, F, hStart, hEnd;
  if (modernEra) {
    const { tf, wf, af, finals } = modernEra;
    mn = tf[3]; Ot = tf[4]; jt = wf[5]; Pt = af[4];
    [gn, vn, bn] = finals.map((m) => m[1]);
  } else {
    [hMatch[0], mn, pn, , Ot, gn, , At, jt, vn, , Pt, bn, xn, F] = modernHandlers
      ? [hMatch[0], hMatch[3], null, null, hMatch[4], hMatch[1], null, null, hMatch[8], hMatch[5], null, hMatch[11], hMatch[9]]
      : hMatch;
    hStart = hMatch.index;
    hEnd = hStart + hMatch[0].length;
  }

  // 5. rowsAnchor & Kn
  // 0.1.15+ rows projection: `let ROWS=N2(j2(`${KEY}\0${LABEL??``}`,INPUT),KEY),NEXT...;`
  // (joiner j2/0.1.14 inline `${a}\0${b??``}` are the same semantic shape)
  const rowsPattern = /let\s+([A-Za-z_$][\w$]*)=[A-Za-z_$][\w$]*\([A-Za-z_$][\w$]*\(`\$\{[A-Za-z_$][\w$]*\}\\0\$\{[A-Za-z_$][\w$]*\?\?``\}`,([A-Za-z_$][\w$]*)\),[A-Za-z_$][\w$]*\)[^;]*;/;
  const rMatch = source.match(rowsPattern);
  assert(rMatch, "Could not locate rows projection anchor");
  const [rowsAnchor, qn, Kn] = rMatch;
  assert(source.indexOf(rowsAnchor) === source.lastIndexOf(rowsAnchor), "Rows projection anchor must be unique");

  const knPattern = new RegExp(`${Kn.replaceAll("$", "\\$")}=\\{[^}]*expandedRunIds:([A-Za-z_$][\\w$]*)[^}]*expandedAttemptIds:([A-Za-z_$][\\w$]*)(?:,expandedWorkGroupIds:([A-Za-z_$][\\w$]*))?`);
  const knMatch = source.match(knPattern);
  assert(knMatch, "Could not locate Kn declaration");
  const [, expandedRunIdsVar, expandedAttemptIdsVar, projectedWorkGroupIds] = knMatch;
  const expandedWorkGroupIdsVar = (modernHandlers || modernEra) ? projectedWorkGroupIds : At;
  assert(expandedWorkGroupIdsVar, "Could not resolve expanded work groups");

  const xfMatch = source.match(/function\s+([A-Za-z_$][\w$]*)\([^)]*\)\{[^}]*&&[A-Za-z_$][\w$]*\.runId!==null&&[A-Za-z_$][\w$]*\.add\([A-Za-z_$][\w$]*\.runId\)/);
  assert(xfMatch, "Could not locate projection function xf");
  const xf = xfMatch[1];

  const qtMatch = source.match(/let\s*\{[^}]*workGroupViewState:([A-Za-z_$][\w$]*)\}\s*=/)
    || source.match(/workGroupViewState:([A-Za-z_$][\w$]*)\}/);
  assert(qtMatch, "Could not locate workGroupViewState (Qt)");
  const Qt = qtMatch[1];

  // useStableCallback: 0.1.14 imports it from ./useStableCallback; 0.1.15+ hosts it inside the
  // diffRendering chunk (useInsertionEffect + useState(()=>(...a)=>n.current(...a)) shape).
  const jaMatch = source.match(/import\s*\{[^}]*\bas\s+([A-Za-z_$][\w$]*)\}\s*from\s*["\x27\x60]\.\/useStableCallback[^"\x27\x60]*["\x27\x60]/);
  let Ja = jaMatch ? jaMatch[1] : null;
  if (!Ja && ctx?.asar) Ja = ensureHostQuery(ctx, "stableCallback", "T3UseStableCallback").local;
  assert(Ja, "Could not resolve useStableCallback (Ja)");

  const callbacks = `
/* ${MARKER} */
const clearHiddenTimelineRows = (nextProjection) => {
  const changed = resetHiddenDisclosures(${qn}, ${xf}(nextProjection), ${Qt});
  if (changed.hiddenAttempts.size) ${Pt}(ids => new Set([...ids].filter(id => !changed.hiddenAttempts.has(id))));
  if (changed.hiddenGroups.size) ${jt}(ids => new Set([...ids].filter(id => !changed.hiddenGroups.has(id))));
};
const ${gn} = ${Ja}(id => {
  ${mn}(\`turn-fold:\${id}\`);
  if (${expandedRunIdsVar}.has(id)) clearHiddenTimelineRows({ ...${Kn}, expandedRunIds: updateDisclosure(${expandedRunIdsVar}, id) });
  ${Ot}(ids => updateDisclosure(ids, id));
});
const ${vn} = ${Ja}((id, rowId) => {
  ${mn}(rowId, ${modernHandlers || modernEra ? "true" : `${At}.has(id) ? undefined : { contentKey: \`\${id}:details\` }`});
  if (${expandedWorkGroupIdsVar}.has(id)) clearHiddenTimelineRows({ ...${Kn}, expandedWorkGroupIds: updateDisclosure(${expandedWorkGroupIdsVar}, id) });
  ${jt}(ids => updateDisclosure(ids, id));
});
const ${bn} = ${Ja}(id => {
  ${mn}(\`attempt-fold:\${id}\`);
  if (${expandedAttemptIdsVar}.has(id)) clearHiddenTimelineRows({ ...${Kn}, expandedAttemptIds: updateDisclosure(${expandedAttemptIdsVar}, id) });
  ${Pt}(ids => updateDisclosure(ids, id));
});
`;

  const flatToolGroupFn =
    `var ${toolGroupVar}=(0,${reactVar}.memo)(function(_t3eProps){` +
    `let{anchorKey:_t3eAnchor,entries:_t3eEntries,groupedEntries:_t3eGrouped,workspaceRoot:_t3eRoot}=_t3eProps,` +
    `{workGroupViewState:_t3eViewState,onToggleWorkEntry:_t3eToggle,onWorkEntryContentReady:_t3eReady}=(0,${reactVar}.use)(${timelineCtx}),` +
    `_t3eT=${useI18n}(),_t3eImages=${viewedImagesHook}(_t3eGrouped),` +
    `_t3eCtxVal=(0,${reactVar}.useMemo)(()=>({state:_t3eViewState,viewedImages:_t3eImages,onToggleEntry:(_t3eKey)=>_t3eToggle(_t3eKey),onContentReady:_t3eKey=>_t3eReady?.(_t3eKey)}),[_t3eViewState,_t3eImages,_t3eToggle,_t3eReady]),` +
    `_t3eChildren=(0,${reactVar}.useMemo)(()=>t3RenderSameFileChildren(_t3eEntries,_t3eRoot),[_t3eEntries,_t3eRoot]);` +
    `return(0,${jsxVar}.jsx)(${workGroupCtx},{value:_t3eCtxVal,children:(0,${jsxVar}.jsx)(${toolGroupContainer},{children:(0,${jsxVar}.jsx)(\`div\`,{role:\`region\`,"aria-label":_t3eT({$_hash:\`ba2e438fdf4bed98\`,$_tree:\`Tool calls\`}),"data-tool-group-scroll":!0,className:\`t3e-tool-group-flat\`,children:_t3eChildren})})})});`;

  // Resolve the five statistics dependencies independently. A failure in one must not
  // silently disable the others (0.1.14 merged several stores into issuePresentation).
  const statsImports = {};
  const statsErrors = [];
  const resolveStat = (key, fn) => {
    if (typeof ctx.ensureChunkImport !== "function") return;
    try {
      statsImports[key] = fn();
    } catch (error) {
      statsErrors.push(`${key}: ${error.message.split("\n")[0]}`);
    }
  };
  for (const [role, alias] of Object.entries({
    checkpointSummaries: "T3UseCheckpointSummaries",
    checkpointDiff: "T3UseCheckpointDiff",
    parseCheckpointDiff: "T3ParseCheckpointDiff",
    reviewQueries: "T3ReviewQueries",
    useQuery: "T3UseDiffQuery",
  })) resolveStat(role, () => ensureHostQuery(ctx, role, alias));
  const checkpointSummaries = statsImports.checkpointSummaries || null;
  const checkpointDiff = statsImports.checkpointDiff || null;
  const parseCheckpointDiff = statsImports.parseCheckpointDiff || null;
  const reviewQueries = statsImports.reviewQueries || null;
  const useQuery = statsImports.useQuery || null;
  // 0.1.14 exposes all five anchors; fail closed instead of silently losing line statistics.
  const requiresTimelineStats = /checkpointSummariesAtom/.test(source) && /fromTurnCount/.test(source) && /dataUpdatedAt:/.test(source);
  assert(!requiresTimelineStats || statsErrors.length === 0, `Timeline statistics imports failed on this host: ${statsErrors.join("; ")}`);

  // The host puts final-answer metadata either under the reply or after trailing work.
  // Both sites share the same component and only run for the terminal reply.
  const metadataCalls = [...source.matchAll(/\(0,([\w$]+)\.jsx\)\(([\w$]+),\{className:`mt-[^`]+`,projectedItem:([\w$]+)\.projectedItem,message:\3\.message,showCopyButton:\3\.showAssistantCopyButton,copyStreaming:\3\.assistantCopyStreaming(,alwaysVisible:!0)?\}\)/g)];
  if (ctx.asar) {
    assert(metadataCalls.length === 2 && metadataCalls[0][2] === metadataCalls[1][2] &&
      metadataCalls.filter((match) => match[4]).length === 1, "Could not resolve both final-answer metadata mounts for the turn changes card");
    assert(checkpointSummaries && checkpointDiff && parseCheckpointDiff, "The turn changes card requires checkpoint summaries and turn diffs");
  }
  const turnFileSummary = ctx.asar ? ensureHostQuery(ctx, "turnFileSummary", "T3TurnFileSummary").local : null;
  const diffPanelStore = ctx.asar ? ensureHostQuery(ctx, "diffPanelStore", "T3TurnDiffPanelStore").local : null;
  const rightPanelStore = ctx.asar ? ensureHostQuery(ctx, "rightPanelStore", "T3TurnRightPanelStore").local : null;
  const metadataSplices = diffPanelStore ? metadataCalls.map((match) => {
    const propsStart = match[0].indexOf("{");
    const text = `t3RenderTurnChangesMeta(${match[2]},${match[0].slice(propsStart, -1)})`;
    ctx.recordInjectedCode(text);
    return { start: match.index, end: match.index + match[0].length, text };
  }) : [];

  const bridge = `
const { T3SameFileGroup, t3RenderSameFileChildren, t3RenderTurnChangesMeta } = createTimelineRuntime({
  React: ${reactVar},
  jsx: ${jsxVar}.jsx,
  jsxs: ${jsxVar}.jsxs,
  Fragment: ${jsxVar}.Fragment,
  workGroupCtx: ${workGroupCtx},
  timelineCtx: ${timelineCtx},
  useI18n: ${useI18n},
  isEntryFailed: ${isEntryFailed},
  getAction: ${getAction},
  extractPaths: ${extractPaths},
  extractReadDetailPath: ${extractReadDetailPath},
  resolveRelPath: ${resolveRelPath},
  WorkRow: ${WorkRow},
  WorkIcon: ${WorkIcon},
  ChevronRight: ${ChevronRight},
  Timestamp: ${Timestamp},
  WorkEntryRow: ${workEntryRow},${checkpointSummaries ? `\n  useCheckpointSummaries: ${checkpointSummaries.local},` : ""}${checkpointDiff ? `\n  useCheckpointDiff: ${checkpointDiff.local},` : ""}${parseCheckpointDiff ? `\n  parseCheckpointDiff: ${parseCheckpointDiff.local},` : ""}${reviewQueries ? `\n  reviewQueries: ${reviewQueries.local},` : ""}${useQuery ? `\n  useQuery: ${useQuery.local},` : ""}${turnFileSummary ? `\n  summarizeTurnFiles: ${turnFileSummary},\n  diffPanelStore: ${diffPanelStore},\n  rightPanelStore: ${rightPanelStore},` : ""}
});
`;

  // Splicing: apply non-overlapping replacements in descending offset order.
  // memo era: rename the three host bindings so the injected callbacks can take their names
  // (their only consumers come after the rows projection). Pre-memo drops the handler block.
  const handlerSplices = modernEra
    ? modernEra.finals.map((m) => ({ start: m.index, end: m.index + m[0].length, text: m[0].replace(`let ${m[1]}=`, () => `let t3eHost_${m[1]}=`) }))
    : [{ start: hStart, end: hEnd, text: modernHandlers ? "" : `let ${mn}=${pn},${xn}=${F}?.runId` }];
  const splices = [
    ...handlerSplices,
    ...metadataSplices,
    { start: tgFn.start, end: tgFn.end, text: flatToolGroupFn },
  ].sort((a, b) => b.start - a.start);
  assert(splices.every((sp, i) => i === 0 || splices[i - 1].start >= sp.end), "Overlapping splices in timeline-collapse");
  let patched = source;
  for (const sp of splices) {
    patched = patched.slice(0, sp.start) + sp.text + patched.slice(sp.end);
  }
  patched = patched.replace(rowsAnchor, () => rowsAnchor + callbacks);

  ctx.recordInjectedCode(callbacks);
  return mountRuntime(patched, ctx, "timeline-ui",
    ["createTimelineRuntime", "disclosureIds", "resetHiddenDisclosures", "updateDisclosure"], bridge);
}

const summaryPatch = {
  id: "timeline-collapse-summary",
  name: "同文件操作摘要去重计数",
  marker: "T3_TIMELINE_SUMMARY_V5",
  legacyMarkers: ["T3_TIMELINE_SUMMARY_V1", "T3_TIMELINE_SUMMARY_V2", "T3_TIMELINE_SUMMARY_V3", "T3_TIMELINE_SUMMARY_V4"],
  targetRegex: /^apps\/server\/dist\/client\/assets\/session-logic-[\w-]+\.js$/,
  targetSpec: {
    pathRegex: /^apps\/server\/dist\/client\/assets\/.*\.js$/,
    preferredRegex: /^apps\/server\/dist\/client\/assets\/(?:session-logic|issuePresentation)-[\w-]+\.js$/,
    includes: ["changedFiles", "relativePath", "file_path"],
  },
  originalHash: "32ad8f899ad580816c51f36170f56b9e15e42688851e10cb34fa83eb0c115526",
  knownHashes: [],
  apply(source, ctx) {
    const keysMatch = source.match(/var\s+([A-Za-z_$][\w$]*)=\[`path`,`filePath`,`file_path`,`relativePath`,`filename`,`fileName`,`newPath`,`oldPath`\];/);
    assert(keysMatch, "Could not locate session-logic path keys anchor");
    const keysAnchor = keysMatch[0];
    const keysVar = keysMatch[1];

    const extractMatch = source.match(/function\s+([A-Za-z_$][\w$]*)\(([A-Za-z_$][\w$]*)\)\{let\s+[A-Za-z_$][\w$]*=\[\];return\s+[A-Za-z_$][\w$]*\(\2,[A-Za-z_$][\w$]*,new Set,0\),[A-Za-z_$][\w$]*\}/);
    assert(extractMatch, "Could not locate session-logic extractFn");
    const extractFn = extractMatch[1];

    const countMatch = source.match(/function\s+([A-Za-z_$][\w$]*)\(([A-Za-z_$][\w$]*),([A-Za-z_$][\w$]*)\)\{if\(\2!==`edit`\)return\s+\3\.length;let\s+[A-Za-z_$][\w$]*=new Set,[A-Za-z_$][\w$]*=0;for\(let\s+[A-Za-z_$][\w$]*\s+of\s+\3\)if\(![A-Za-z_$][\w$]*\.changedFiles\|\|[A-Za-z_$][\w$]*\.changedFiles\.length===0\)[A-Za-z_$][\w$]*\+=1;else for\(let\s+[A-Za-z_$][\w$]*\s+of\s+[A-Za-z_$][\w$]*\.changedFiles\)[A-Za-z_$][\w$]*\.add\([A-Za-z_$][\w$]*\);return\s+[A-Za-z_$][\w$]*\.size\+[A-Za-z_$][\w$]*\}/)
      || source.match(/function\s+([\w$]+)\(([\w$]+),([\w$]+)\)\{if\(\2!==`edit`&&\2!==`read`\)return\s+\3\.length;let\s+([\w$]+)=new Set,([\w$]+)=0;for\(let\s+([\w$]+)\s+of\s+\3\)\{let\s+([\w$]+)=[\w$]+\(\2,\6\);if\(\7\.length===0\)\5\+=1;else for\(let\s+([\w$]+)\s+of\s+\7\)\4\.add\(\8\)\}return\s+\4\.size\+\5\}/);
    assert(countMatch, "Could not locate session-logic We count anchor");
    const countAnchor = countMatch[0];
    const countFn = countMatch[1];

    const vMatch = source.match(/function\s+([A-Za-z_$][\w$]*)\([A-Za-z_$][\w$]*\)\{[^}]*?dynamic_tool`\?[A-Za-z_$][\w$]*\.input:[A-Za-z_$][\w$]*\?\.arguments\?\?[A-Za-z_$][\w$]*\?\.input\?\?[A-Za-z_$][\w$]*\?\.rawInput\}/);
    assert(vMatch, "Could not locate session-logic V (tool input extractor)");
    const V = vMatch[1];

    const beMatch =
      source.match(/function\s+([A-Za-z_$][\w$]*)\([A-Za-z_$][\w$]*\)\{if\([A-Za-z_$][\w$]*\.toolLifecycleStatus===`failed`\)return null;let\s+[A-Za-z_$][\w$]*=[A-Za-z_$][\w$]*\.viewedImagePath\?\.trim\(\);/)
      || source.match(/function\s+([A-Za-z_$][\w$]*)\([A-Za-z_$][\w$]*\)\{return\s+[A-Za-z_$][\w$]*\.toolLifecycleStatus===`failed`\|\|[A-Za-z_$][\w$]*\.toolLifecycleStatus===`inProgress`\?null:[A-Za-z_$][\w$]*\([A-Za-z_$][\w$]*\)\}/)
      || source.match(/function\s+([A-Za-z_$][\w$]*)\([A-Za-z_$][\w$]*\)\{let\s+[A-Za-z_$][\w$]*=[A-Za-z_$][\w$]*\.viewedImagePath\?\.trim\(\);/);
    assert(beMatch, "Could not locate session-logic Be (read detail extractor)");
    const Be = beMatch[1];

    const replacementBe = `function ${countFn}(e,t){/* ${summaryPatch.marker} */
      if (e !== "edit" && e !== "read") return t.length;
      const paths = new Set();
      const fileCount = (files) => files?.length ?? files?.size ?? 0;
      let unknown = 0;
      for (const entry of t) {
        let files;
        if (e === "edit") {
          files = fileCount(entry.changedFiles) > 0 ? entry.changedFiles : ${extractFn}(${V}(entry));
        } else {
          const path = ${Be}(entry);
          files = path ? [path] : ${extractFn}({ input: ${V}(entry), detail: entry.detail });
        }
        if (!fileCount(files)) unknown++;
        else for (const file of files) {
          const path = String(file ?? "").trim().replaceAll("\\\\", "/").replace(/^\\.\\//, "");
          paths.add(/^[A-Za-z]:\\//.test(path) ? path.toLowerCase() : path);
        }
      }
      return paths.size + unknown;
    }`;

    const replacementKeys = `var ${keysVar}=[\`path\`,\`Path\`,\`filePath\`,\`file_path\`,\`relativePath\`,\`filename\`,\`fileName\`,\`targetFile\`,\`target_file\`,\`targetPath\`,\`target_path\`,\`newPath\`,\`oldPath\`];`;

    const patched = source
      .replace(keysAnchor, replacementKeys)
      .replace(countAnchor, () => replacementBe);

    if (ctx?.recordInjectedCode) {
      ctx.recordInjectedCode(replacementBe);
    }

    return patched;
  },
};

module.exports = {
  id: ID,
  name: NAME,
  marker: MARKER,
  legacyMarkers: LEGACY_MARKERS,
  targetRegex: THREAD_TIMELINE.preferredRegex,
  targetSpec: TARGET_SPEC,
  originalHash: ORIGINAL_HASH,
  knownHashes: KNOWN_HASHES,
  apply,
  summaryPatch,
  disclosureIds,
  resetHiddenDisclosures,
  updateDisclosure,
  t3NormFilePath,
  t3ExtractWorkEntryPaths,
  t3GetFoldableFileInfo,
  t3FormatReadRanges,
  t3AggregateEditStats,
  groupSameFileEntries,
};
