"use strict";

const assert = require("node:assert/strict");
const { ensureHostQuery } = require("../host-queries.cjs");
const { loadRuntimeExports, mountRuntime } = require("../runtime-loader.cjs");

const ID = "files-changes-explorer";
const MARKER = "T3_FILES_CHANGES_EXPLORER_V20";
const LEGACY_MARKERS = Array.from({ length: 19 }, (_, index) => "T3_FILES_CHANGES_EXPLORER_V" + (index + 1));
const TARGET_REGEX = /^apps\/server\/dist\/client\/assets\/FilePreviewPanel-[\w-]+\.js$/;
const ORIGINAL_HASH = "6aaca499d1cf5cb25b8848bf65ec1845a5fd1aaf651f2a914a62308ad0808a19";
const KNOWN_HASHES = [];

const FILE_DIFF_SPEC = {
  pathRegex: /^apps\/server\/dist\/client\/assets\/[^/]+\.js$/,
  includes: ["FileDiff: EditContext is not attached"],
};

const TARGET_SPEC = {
  pathRegex: /^apps\/server\/dist\/client\/assets\/.*\.js$/,
  preferredRegex: /^apps\/server\/dist\/client\/assets\/FilePreviewPanel-[\w-]+\.js$/,
  includes: ["hostFolder", "onOpenFile"],
  anyIncludes: [
    ["selectedPath", "selectedFilePath"],
    ["data-file-browser-panel", "searchQuery"],
  ],
};

const { t3NormalizeRelPath, t3BuildChangedFileTree } = loadRuntimeExports("files-explorer-ui");

function ensureFileDiffImport(ctx) {
  return ctx.ensureChunkImport(FILE_DIFF_SPEC, (name, _source, _export, decl) => {
    const body = decl(name);
    return body.includes("fileDiff:") && body.includes("renderHeaderFilenameSuffix:") && body.includes("disableWorkerPool:");
  }, "T3FeHostFileDiff", "FileDiff");
}

function apply(source, ctx) {
  assert(
    ctx && typeof ctx.ensureChunkImport === "function" && typeof ctx.addRuntimeAsset === "function",
    "files-changes-explorer requires a PatchContext with ensureChunkImport and addRuntimeAsset"
  );

  const gitQueries = ensureHostQuery(ctx, "gitQueries", "t3GitQueries");
  const reviewQueries = ensureHostQuery(ctx, "reviewQueries", "t3FeReviewQueries");
  const useQuery = ensureHostQuery(ctx, "useQuery", "t3UseQuery");
  const parseDiff = ensureHostQuery(ctx, "parseCheckpointDiff", "t3FeParseDiff");
  const fileDiff = ensureFileDiffImport(ctx);

  const diffPanelStore = ensureHostQuery(ctx, "diffPanelStore", "t3DiffPanelStore");
  const rightPanelStore = ensureHostQuery(ctx, "rightPanelStore", "t3RightPanelStore");

  // 2. Resolve React and JSX bindings dynamically
  const { react: reactVar, jsx: jsxVar } = ctx.resolveReactBindings?.() || {};
  assert(reactVar && jsxVar, "Could not resolve React/JSX bindings for files-changes-explorer");

  // 3. Match memo anchor structurally
  const memoRe = /([A-Za-z_$][\w$]*)\[\d+\]!==([A-Za-z_$][\w$]*)\|\|\1\[\d+\]!==([A-Za-z_$][\w$]*)\?\(([A-Za-z_$][\w$]*)=\2\?\(0,([A-Za-z_$][\w$]*)\.jsx\)\(([A-Za-z_$][\w$]*),\{resizable:!!([A-Za-z_$][\w$]*),children:\(0,\5\.jsx\)\(`div`,\{className:`contents`,onClick:([A-Za-z_$][\w$]*),onKeyDown:[A-Za-z_$][\w$]*=>\{[A-Za-z_$][\w$]*\.key===`Enter`&&\8\([A-Za-z_$][\w$]*\)\},children:\(0,\5\.jsx\)\(([A-Za-z_$][\w$]*),\{environmentId:([A-Za-z_$][\w$]*),cwd:([A-Za-z_$][\w$]*)\?\?([A-Za-z_$][\w$]*),/;
  const memoMatch = source.match(memoRe);
  assert(memoMatch, "Could not locate memo anchor in FilePreviewPanel bundle");

  const [
    memoFull,
    slotArray,
    ktVar,
    MVar,
    srVar,
    memoJsxVar,
    rnVar,
    YVar,
    PnVar,
    childFn,
    envVar,
    ftVar,
    rVar,
  ] = memoMatch;

  // Resolve slot index for sr from following cache write
  const srSlotMatch = source.slice(memoMatch.index).match(new RegExp(`${srVar}=${slotArray}\\[(\\d+)\\]`));
  assert(srSlotMatch, "Could not resolve memo slot index for FilePreviewPanel");
  const srSlotIdx = srSlotMatch[1];

  // Resolve threadRef in parent component
  const parentFn = ctx.findEnclosingFunction?.(memoMatch.index);
  assert(parentFn, "Could not locate FilePreviewPanel parent");
  const parentSource = source.slice(parentFn.start, parentFn.end);
  const parentBody = source.slice(parentFn.start, memoMatch.index);
  const threadRefMatch = parentBody.match(/\bthreadRef:([A-Za-z_$][\w$]*)/);
  assert(threadRefMatch, "Could not resolve threadRef local in FilePreviewPanel parent");
  const threadRefVar = threadRefMatch[1];

  const memoCondPrefix = memoFull.split("?(")[0];
  const memoReplacement = `${memoCondPrefix}||(${ktVar}&&${slotArray}[${srSlotIdx}]?.props?.children?.props?.children?.props?.threadRef!==${threadRefVar})?(${srVar}=${ktVar}?(0,${memoJsxVar}.jsx)(${rnVar},{resizable:!!${YVar},children:(0,${memoJsxVar}.jsx)(\`div\`,{className:\`contents\`,onClick:${PnVar},onKeyDown:e=>{e.key===\`Enter\`&&${PnVar}(e)},children:(0,${memoJsxVar}.jsx)(${childFn},{threadRef:${threadRefVar},environmentId:${envVar},cwd:${ftVar}??${rVar},`;

  // The explorer and file contents are siblings. Wrap only the file contents.
  const parentProps = parentSource.match(/^function\s+[\w$]+\(([\w$]+)\)/)?.[1];
  const themeVar = parentBody.match(/\{resolvedTheme:([\w$]+)\}=/)?.[1];
  const leftLayouts = parentBody.matchAll(/let ([\w$]+);(?=[\w$]+\[\d+\]!==[\w$]+\|\|[\w$]+\[\d+\]!==[\w$]+\|\|[\w$]+\[\d+\]!==([\w$]+)\?\(\1=\(0,[\w$]+\.jsxs\)\(`div`,\{className:[\w$]+,children:\[([\w$]+),\2\]\}\))/g);
  // The file body is the final two-child layout before the explorer is built.
  const [leftLayout, , previewVar] = Array.from(leftLayouts).at(-1) ?? [];
  assert(parentProps && themeVar && leftLayout && previewVar, "Could not resolve file preview content slot");
  // Keep the native rendered/source controls, including their reveal bookkeeping.
  // Resolve locals from the toggle's behavior instead of fixed minified bindings.
  const nativeToggle = parentBody.match(/([\w$]+)&&([\w$]+)\?\(0,([\w$]+)\.jsx\)\(([\w$]+),\{label:([\w$]+)\(([\w$]+),([\w$]+),([\w$]+)\),pressed:\7,onPress:\(\)=>\{let ([\w$]+)=!\7;([\w$]+)\(\9\),([\w$]+)\(\9&&([\w$]+)!==null\?\{path:\12,requestId:([\w$]+)\}:null\)\}/);
  const headerVar = parentBody.match(/\(([\w$]+)=[\w$]+\?\(0,[\w$]+\.jsxs\)\(`div`,\{className:[\w$]+,"data-surface-subheader":!0,children:\[/)?.[1];
  assert(headerVar && nativeToggle, "Could not resolve native file preview toggle");
  const [, canRender, renderKind, , , , , rendered, , , setRendered, setReveal, filePath, revealId] = nativeToggle;
  const { source: resizedParent, cacheVar, slots: [propsSlot, themeSlot, headerSlot, previewSlot, contentSlot, toolbarSlot] } =
    ctx.allocateMemoSlots(parentSource, 6);
  const wrapPreview = `if(${cacheVar}[${propsSlot}]!==${parentProps}||${cacheVar}[${themeSlot}]!==${themeVar}||${cacheVar}[${headerSlot}]!==${headerVar}||${cacheVar}[${previewSlot}]!==${previewVar}){${cacheVar}[${propsSlot}]=${parentProps};${cacheVar}[${themeSlot}]=${themeVar};${cacheVar}[${headerSlot}]=${headerVar};${cacheVar}[${previewSlot}]=${previewVar};${cacheVar}[${toolbarSlot}]=(0,${memoJsxVar}.jsx)(T3FilePreviewHeader,{filePanel:${parentProps},header:${headerVar},previewControl:{canRender:${canRender}&&!!${renderKind},active:${rendered},setActive:t3FeNext=>{${setRendered}(t3FeNext);${setReveal}(t3FeNext&&${filePath}!==null?{path:${filePath},requestId:${revealId}}:null)}}});${cacheVar}[${contentSlot}]=(0,${memoJsxVar}.jsx)(T3FilePreviewContent,{filePanel:${parentProps},theme:${themeVar},preview:${previewVar}})}${headerVar}=${cacheVar}[${toolbarSlot}];${previewVar}=${cacheVar}[${contentSlot}];`;
  const patchedParent = resizedParent
    .replace(leftLayout, () => wrapPreview + leftLayout)
    .replace(nativeToggle[0], () => nativeToggle[0].replace(`{label:`, `{"data-t3e-native-preview":true,label:`))
    .replace(memoFull, () => memoReplacement);

  // 4. Match return anchor structurally
  const retRe = /let\s+([A-Za-z_$][\w$]*);return\s+([A-Za-z_$][\w$]*\[\d+\]!==[A-Za-z_$][\w$]*\|\|[^{]+)\?\(\1=\(0,([A-Za-z_$][\w$]*)\.jsxs?\)\(`div`,\{className:`flex min-h-0 flex-1 flex-col bg-background`,"data-file-browser-panel":([A-Za-z_$][\w$]*),([^}]*),children:\[([A-Za-z_$][\w$]*),([A-Za-z_$][\w$]*),([A-Za-z_$][\w$]*),([A-Za-z_$][\w$]*),([A-Za-z_$][\w$]*)]\}\)[^:]*:\1=[A-Za-z_$][\w$]*\[\d+\],\1\}/;
  const retMatch = source.match(retRe);
  assert(retMatch, "Could not locate return anchor in FilePreviewPanel bundle");

  const [
    retFull,
    itVar,
    memoCond,
    retJsxVar,
    panelAttr,
    listeners,
    Ot,
    jt,
    Nt,
    Pt,
    Ft,
  ] = retMatch;

  // Resolve child function parameters and variables
  const childFnDecl = ctx?.findEnclosingFunction ? ctx.findEnclosingFunction(retMatch.index) : null;
  const childBody = childFnDecl
    ? source.slice(childFnDecl.start, retMatch.index)
    : source.slice(Math.max(0, retMatch.index - 8000), retMatch.index);

  const paramMatch = childBody.match(/^function\s+[A-Za-z_$][\w$]*\(([A-Za-z_$][\w$]*)\)\{/);
  const paramVar = paramMatch?.[1];
  const childEnvVar = childBody.match(/\benvironmentId:([A-Za-z_$][\w$]*)/)?.[1];
  const childCwdVar = childBody.match(/\bcwd:([A-Za-z_$][\w$]*)/)?.[1];
  const selPathVar = childBody.match(/\bselectedPath:([A-Za-z_$][\w$]*)/)?.[1];
  const onOpenVar = childBody.match(/\bonOpenFile:([A-Za-z_$][\w$]*)/)?.[1];
  const hostFolderProp = childBody.match(/\bhostFolder:([A-Za-z_$][\w$]*)/)?.[1];
  const hostFolderVar = hostFolderProp
    ? childBody.match(new RegExp(`([A-Za-z_$][\\w$]*)=${hostFolderProp}!==void 0&&${hostFolderProp}`))?.[1]
    : null;
  const searchVar = childBody.match(/\[([A-Za-z_$][\w$]*),\s*[A-Za-z_$][\w$]*\]\s*=\s*(?:\(0,\s*)?[A-Za-z_$][\w$]*\.useState\)?\(\s*[`\x27"]{2}\s*\)/)?.[1];
  // Header expand/collapse-all handler; 0.1.16 folds the expanded flags into one variable first.
  const expandAllMatch = childBody.match(/\(\)=>\{let ([A-Za-z_$][\w$]*)=!([A-Za-z_$][\w$]*);([A-Za-z_$][\w$]*)\(\1\),([A-Za-z_$][\w$]*)\(([A-Za-z_$][\w$]*),\1\?([A-Za-z_$][\w$]*):([A-Za-z_$][\w$]*),\1\)\}/);
  assert(expandAllMatch, "Could not locate the file tree expand/collapse-all handler");
  assert(
    paramVar && childEnvVar && childCwdVar && selPathVar && onOpenVar && hostFolderProp && hostFolderVar && searchVar,
    "Could not resolve FilePreviewPanel child component locals"
  );

  const expandSyncProp = ",expandAllSyncRef:t3FeExpandRef";
  const retReplacement = `return(0,${retJsxVar}.jsx)(\`div\`,{className:\`flex min-h-0 flex-1 flex-col bg-background\`,"data-file-browser-panel":${panelAttr},${listeners},children:(0,${retJsxVar}.jsx)(T3FilesChangesLayout,{header:${Ot},errorNode:${jt},moreNode:${Nt},loadingNode:${Pt},allFilesNode:${Ft},environmentId:${childEnvVar},cwd:${childCwdVar},threadRef:${paramVar}.threadRef,searchQuery:${searchVar},selectedPath:${selPathVar},onOpenFile:${onOpenVar},hostFolder:${hostFolderVar}${expandSyncProp}})})}`;

  // 5. Replace anchors
  let patched = source
    .replace(parentSource, () => patchedParent)
    .replace(retFull, () => retReplacement);
  const [expandFull, evVar, openVar, setVar, applyVar, modelVar, openPaths, closedPaths] = expandAllMatch;
  patched = patched
    .replace(paramMatch[0], () => `${paramMatch[0]}let t3FeExpandRef=(0,${reactVar}.useRef)(null);`)
    .replace(expandFull, () => `()=>{let ${evVar}=!${openVar};${setVar}(${evVar}),${applyVar}(${modelVar},${evVar}?${openPaths}:${closedPaths},${evVar}),t3FeExpandRef.current?.(${evVar})}`);
  const treeCssMatch = patched.match(/renderRowDecoration:([A-Za-z_$][\w$]*),search:!1,onSearchChange:([A-Za-z_$][\w$]*),unsafeCSS:([A-Za-z_$][\w$]*)/);
  if (treeCssMatch) {
    const [treeCssFull, decVar, searchChVar, cssVar] = treeCssMatch;
    const flatFix = `\\n[data-item-section="content"]{display:flex;align-items:center}[data-item-flattened-subitems]{display:inline-flex;align-items:center;min-width:0;max-width:100%}[data-item-flattened-subitem]{display:inline-flex;align-items:center;min-width:0}\\n`;
    patched = patched.replace(
      treeCssFull,
      () => `renderRowDecoration:${decVar},search:!1,onSearchChange:${searchChVar},unsafeCSS:${cssVar}+\`${flatFix}\``
    );
  }

  const bridge = `/* ${MARKER} */
const { T3FilesChangesLayout, T3FilePreviewContent, T3FilePreviewHeader } = createFilesExplorerRuntime({
  React: ${reactVar},
  jsx: ${jsxVar}.jsx,
  jsxs: ${jsxVar}.jsxs,
  gitQueries: ${gitQueries.local},
  reviewQueries: ${reviewQueries.local},
  useQuery: ${useQuery.local},
  parseDiff: ${parseDiff.local},
  FileDiff: ${fileDiff.local},
  diffPanelStore: ${diffPanelStore.local},
  rightPanelStore: ${rightPanelStore.local},
});
`;

  return mountRuntime(patched, ctx, "files-explorer-ui", ["createFilesExplorerRuntime"], bridge);
}

module.exports = {
  id: ID,
  name: "文件侧边栏「所有更改 / 已更改的文件 / 所有文件」上下分层联动",
  marker: MARKER,
  legacyMarkers: LEGACY_MARKERS,
  ensureFileDiffImport,
  targetSpec: TARGET_SPEC,
  targetRegex: TARGET_REGEX,
  originalHash: ORIGINAL_HASH,
  knownHashes: KNOWN_HASHES,
  apply,
  t3NormalizeRelPath,
  t3BuildChangedFileTree,
};
