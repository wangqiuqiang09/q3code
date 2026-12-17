"use strict";

const assert = require("node:assert/strict");
const { findUniqueFunction, parseImports } = require("../js-ast.cjs");
const { THREAD_ROUTE } = require("../resolver.cjs");

const ID = "new-chat-layout";
const MARKER = "T3_NEW_CHAT_LAYOUT_V15";
const LEGACY_MARKERS = Array.from({ length: 14 }, (_, index) => `T3_NEW_CHAT_LAYOUT_V${index + 1}`);
const ORIGINAL_HASH = "b1c8a85b0adf424f0bd97b51c267435889fa8730a349e4e29760538581856e77";
const KNOWN_HASHES = [];

function extractChatSymbols(source, ctx) {
  const gVFn = findUniqueFunction(
    source,
    (_fn, src) => src.includes("activeProjectRef") && src.includes("activeProjectTitle") && src.includes("scratchWorkspaceRootFor"),
    "project-picker-component",
    ctx?.getTokens?.()
  );
  const src = gVFn.source;

  // React & JSX
  let react = null;
  let jsx = null;
  if (ctx?.resolveReactBindings) {
    const rb = ctx.resolveReactBindings();
    react = rb.react;
    jsx = rb.jsx;
  } else {
    const jsxUse = source.match(/\(0,\s*([A-Za-z_$][\w$]*)\.jsxs?\)\(/);
    if (jsxUse) jsx = jsxUse[1];
    const reactUse = source.match(/(?:\(0,\s*([A-Za-z_$][\w$]*)\.(?:useState|useRef|useEffect|useMemo|useLayoutEffect|memo|createContext)\)|([A-Za-z_$][\w$]*)\.(?:Suspense|Fragment|memo|useState|useRef))/);
    if (reactUse) react = reactUse[1] || reactUse[2];
  }
  assert(react && jsx, "Could not resolve React/JSX bindings for new-chat-layout");

  // Class merger: take the one the composer footer itself calls. 0.1.16 ships two functions of
  // the same shape, so matching by declaration alone is ambiguous.
  const Dr = source.match(/"data-chat-composer-footer":`true`,className:([A-Za-z_$][\w$]*)\(/)?.[1];
  assert(Dr, "Could not resolve cn/clsx helper for new-chat-layout");

  // Branch picker component (IP)
  const branchFn = findUniqueFunction(
    source,
    (_fn, s) => s.includes("effectiveEnvModeOverride") && s.includes("activeThreadBranchOverride") && s.includes("onActiveThreadBranchOverrideChange"),
    "branch-picker-component",
    ctx?.getTokens?.()
  );
  const IP = branchFn.name;

  // The host's new-chat heading component owns the project hooks and renders the project dropdown
  // (its own component since 0.1.16). The tray reuses that dropdown and only reads the data it needs.
  const pick = (pattern, label) => {
    const match = src.match(pattern);
    assert(match, `Could not extract ${label} from the new-chat heading component`);
    return match;
  };
  const [, an, Vs, uv, xv] = pick(/\{draftId:[\w$]+,activeProjectRef:[\w$]+,activeProjectTitle:[\w$]+\}=[\w$]+,[\w$]+=([\w$]+)\(\),[\w$]+=([\w$]+)\(\),[\w$]+=[\w$]+\([\w$]+\),\{environments:[\w$]+\}=([\w$]+)\(\),[\w$]+=([\w$]+)\(\)/, "host hooks");
  const [, Qd, cv, y, Sp] = pick(/\{scratchEnvironmentId:[\w$]+,scratchWorkspaceRootFor:[\w$]+,openScratchProject:[\w$]+\}=([\w$]+)\(\),[\w$]+=([\w$]+)\(\),[\w$]+=([\w$]+)\(([\w$]+)\)/, "scratch and thread hooks");
  const addProjectDialog = pick(/([\w$]+)\(\{open:`add-project`,draftId:/, "add-project dialog")[1];
  const [, , , envMapVar, groupsVar, rd] = pick(/new Map\([\w$]+\.map\(([\w$]+)\)\),([\w$]+)\[\d+\]=[\w$]+,\2\[\d+\]=([\w$]+)\);let ([\w$]+)=([\w$]+)\(\3\)/, "project grouping");
  assert(envMapVar && groupsVar, "Could not resolve project grouping locals");
  const mapCalls = [...src.matchAll(/=new Map\([\w$]+\.map\(([\w$]+)\)\)/g)].map((m) => m[1]);
  assert.equal(mapCalls.length, 2, "Could not resolve environment label and machine mappers");
  const [TV, wV] = mapCalls;
  const groupsRef = groupsVar.replaceAll("$", "\\$");
  const TC = pick(new RegExp(`\\{[\\w$]+=([\\w$]+)\\(${groupsRef}\\);`), "pickable groups")[1];
  const wC = pick(new RegExp(`\\([\\w$]+=([\\w$]+)\\(${groupsRef}\\),[\\w$]+\\[\\d+\\]=${groupsRef},`), "multi-machine check")[1];
  const Rt = pick(/memberProjectRefs\.some\([\w$]+=>([\w$]+)\([\w$]+\)===\1\(/, "project ref key")[1];
  const Ib = pick(/[\w$]+!==null&&([\w$]+)\(([\w$]+),[\w$]+\(\2\.environmentId\)\)/, "scratch project check")[1];
  const hasProjects = pick(/=[\w$]+\.some\(([\w$]+)\),[\w$]+\[/, "pickable project check")[1];
  const [, switchDraftFn, , Rr, L] = pick(/,!([\w$]+)\([\w$]+,([\w$]+)\)\)\)\{let [\w$]+=([\w$]+)\(\2\.environmentId,\2\.id\),[\w$]+=([\w$]+)\.getState\(\)\.getDraftSession\([\w$]+\)\?\.group/, "draft project switch");
  const ProjectPicker = pick(/\(0,\s*[\w$]+\.jsx\)\(([\w$]+),\{pickableGroups:/, "project dropdown")[1];

  return {
    react, jsx, Dr, IP, an, Vs, uv, xv, cv, y, Sp, Qd, addProjectDialog, TV, rd, wV, TC, wC, Rt, Ib,
    hasProjects, switchDraftFn, Rr, L, ProjectPicker
  };
}

function extractCompiledHash(source, text) {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (
    source.match(new RegExp(`\\{\\$_hash:[\\x60"']([0-9a-f]+)[\\x60"'],\\$_tree:[\\x60"']${escaped}[\\x60"']\\}`))?.[1]
    || source.match(new RegExp(`_hash:[\\x60"']([0-9a-f]+)[\\x60"'],children:[\\x60"']${escaped}[\\x60"']`))?.[1]
    || null
  );
}

function buildInjectedComponents(sym, compiledMessages, source = "") {
  const message = (text) => {
    if (!compiledMessages) return JSON.stringify(text);
    const hash = extractCompiledHash(source, text);
    return JSON.stringify(hash ? { $_hash: hash, $_tree: text } : { $_tree: text });
  };
  const {
    jsx, react, Dr, IP, an, Vs, uv, xv, cv, y, Sp, Qd, addProjectDialog, TV, rd, wV, TC, wC, Rt, Ib,
    hasProjects, switchDraftFn, Rr, L, ProjectPicker
  } = sym;

  return `
/* ${MARKER} */
const T3_NO_PROJECT_VAL = "__t3e_no_project__";

function t3NcIsZh() {
  return typeof document !== "undefined" && /^zh/i.test(document.documentElement?.lang || (typeof navigator !== "undefined" ? navigator.language : "") || "");
}

function t3EnsureNcStyles() {
  if (typeof document === "undefined" || !document.head || typeof document.createElement !== "function" || document.getElementById("t3e-nc-styles")) return;
  const st = document.createElement("style");
  st.id = "t3e-nc-styles";
  st.textContent = [
    '[data-t3e-new-chat-layout="true"] [data-chat-composer-stack] { padding-bottom: 6px; }',
    '[data-t3e-new-chat-layout="true"] [data-chat-composer-stack] .min-h-0 > .relative.z-0 { display: none !important; }',
    '.t3e-nc-hero { pointer-events: none; display: flex; flex: 1 1 0%; min-height: 0; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px var(--chat-lane-inset-end, 24px) 32px var(--chat-lane-inset-start, 24px); user-select: none; }',
    '.t3e-nc-hero-icon { width: 44px; height: 44px; flex-shrink: 0; color: var(--cx-ink-4, var(--muted-foreground, #8e8ea0)); opacity: 0.75; }',
    '.t3e-nc-hero-title { margin: 0; font-size: 28px; font-weight: 400; line-height: 1.35; letter-spacing: -0.02em; text-align: center; color: var(--cx-ink-1, var(--foreground, #0d0d0d)); }',
    '.t3e-nc-hero-project-btn { pointer-events: auto; display: inline; border: 0; border-bottom: 1.5px dotted var(--cx-ink-3, var(--muted-foreground, #66666e)); border-radius: 0; padding: 0 2px 1px; background: transparent; color: var(--cx-ink-1, var(--foreground, #0d0d0d)); font: inherit; cursor: pointer; transition: border-color 140ms ease, opacity 140ms ease; }',
    '.t3e-nc-hero-project-btn:hover { border-bottom-color: var(--cx-ink-1, var(--foreground, #0d0d0d)); border-bottom-style: solid; }',
    '.t3e-nc-tray { pointer-events: auto; position: relative; display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 var(--chat-composer-drawer-inset, 22px) 0; background: var(--cx-bubble, var(--muted, #f4f4f5)); border: 0; border-radius: 16px 16px 0 0; padding: 5px 12px; }',
    '.t3e-nc-tray-left { display: flex; min-width: 0; align-items: center; gap: 6px; }',
    '.t3e-nc-rel { position: relative; }',
    '.t3e-nc-icon { width: 15px; height: 15px; flex-shrink: 0; }',
    '.t3e-nc-dots-icon, .t3e-nc-clear-icon { width: 14px; height: 14px; flex-shrink: 0; }',
    '.t3e-nc-trunc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.t3e-nc-env-btn, .t3e-nc-proj-empty { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px; border: 0; border-radius: 999px; background: transparent; font-size: 13px; line-height: 20px; transition: background-color 140ms ease, color 140ms ease; }',
    '.t3e-nc-env-btn { color: var(--cx-ink-1, var(--foreground, #0d0d0d)); font-weight: 500; cursor: default; }',
    '.t3e-nc-env-btn.is-interactive { cursor: pointer; }',
    '.t3e-nc-proj-empty { color: var(--cx-ink-3, var(--muted-foreground, #66666e)); cursor: pointer; }',
    '.t3e-nc-env-btn.is-interactive:hover, .t3e-nc-env-btn.is-open, .t3e-nc-proj-empty:hover { background: var(--cx-hover, var(--accent, rgba(127, 127, 127, 0.1))); color: var(--cx-ink-1, var(--foreground, #0d0d0d)); }',
    '.t3e-nc-hero-group { margin: 0; font-size: 13px; color: var(--cx-ink-3, var(--muted-foreground, #66666e)); }',
    '.t3e-nc-proj-pill { display: inline-flex; align-items: center; gap: 6px; height: 30px; max-width: 240px; padding: 0 12px 0 8px; border-radius: 999px; background: var(--cx-chip, var(--secondary, #ececef)); color: var(--cx-ink-1, var(--foreground, #0d0d0d)); font-size: 13px; }',
    '.t3e-nc-proj-clear { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; border: 0; border-radius: 999px; padding: 0; background: transparent; color: var(--cx-ink-2, var(--muted-foreground, #52525b)); cursor: pointer; transition: color 140ms ease, transform 120ms ease; }',
    '.t3e-nc-proj-clear:hover { color: var(--cx-ink-1, var(--foreground, #0d0d0d)); transform: scale(1.06); }',
    '.t3e-nc-proj-pill [data-draft-project-trigger], .t3e-nc-proj-empty [data-draft-project-trigger] { min-width: 0; max-width: 196px; height: auto; padding: 0 2px; border: 0 !important; background: transparent !important; box-shadow: none !important; color: inherit !important; font-size: 13px !important; line-height: 20px !important; cursor: pointer; }',
    '.t3e-nc-proj-pill [data-draft-project-trigger] { font-weight: 500; }',
    '.t3e-nc-more-btn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 0; border-radius: 999px; background: var(--cx-chip, var(--secondary, #ececef)); color: var(--cx-ink-2, var(--muted-foreground, #52525b)); cursor: pointer; transition: background-color 140ms ease, color 140ms ease; }',
    '.t3e-nc-more-btn:hover, .t3e-nc-more-btn.is-open { background: var(--cx-selected, var(--accent, rgba(127, 127, 127, 0.16))); color: var(--cx-ink-1, var(--foreground, #0d0d0d)); }',
    '.t3e-nc-popover { position: absolute; left: 0; bottom: calc(100% + 8px); z-index: 60; min-width: 248px; max-width: 300px; padding: 8px; border-radius: 14px; background: var(--cx-surface, var(--popover, var(--background, #ffffff))); box-shadow: var(--cx-pop-shadow, 0 8px 28px -6px rgba(0, 0, 0, 0.18), 0 0 0 1px var(--border, rgba(127, 127, 127, 0.2))); color: var(--cx-ink-1, var(--popover-foreground, var(--foreground, #0d0d0d))); }',
    '.t3e-nc-more-pop { min-width: 276px; padding: 10px 10px 8px; }',
    '.t3e-nc-pop-title { padding: 2px 8px 8px; font-size: 12px; font-weight: 500; color: var(--cx-ink-3, var(--muted-foreground, #66666e)); }',
    '.t3e-nc-pop-item { display: flex; width: 100%; align-items: center; gap: 8px; height: 34px; padding: 0 10px; border: 0; border-radius: 9px; background: transparent; color: var(--cx-ink-1, var(--foreground, #0d0d0d)); font-size: 13px; cursor: pointer; transition: background-color 120ms ease; }',
    '.t3e-nc-pop-item:hover, .t3e-nc-pop-item.is-active { background: var(--cx-hover, var(--accent, rgba(127, 127, 127, 0.1))); }',
    '.t3e-nc-pop-item-label { min-width: 0; flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }',
    '.t3e-nc-check { font-size: 12px; font-weight: 600; color: var(--cx-accent, var(--primary, #2563eb)); }',
    '.t3e-nc-more-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 36px; padding: 4px 10px; border-radius: 9px; cursor: pointer; transition: background-color 120ms ease; }',
    '.t3e-nc-more-row:hover { background: var(--cx-hover, var(--accent, rgba(127, 127, 127, 0.1))); }',
    '.t3e-nc-more-label { display: flex; min-width: 0; align-items: center; gap: 8px; font-size: 13px; color: var(--cx-ink-1, var(--foreground, #0d0d0d)); }',
    '.t3e-nc-switch { position: relative; display: inline-flex; align-items: center; width: 34px; height: 20px; padding: 2px; border: 0; border-radius: 999px; background: rgba(127, 127, 127, 0.28); cursor: pointer; flex-shrink: 0; transition: background-color 160ms ease; }',
    '.t3e-nc-switch.is-on { background: var(--cx-accent, var(--primary, #2563eb)); }',
    '.t3e-nc-switch:disabled { opacity: 0.45; cursor: not-allowed; }',
    '.t3e-nc-switch-thumb { width: 16px; height: 16px; border-radius: 999px; background: var(--cx-surface, var(--background, #ffffff)); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22); transform: translateX(0); transition: transform 160ms ease; }',
    '.dark .t3e-nc-switch.is-on .t3e-nc-switch-thumb { background: #ffffff; }',
    '.t3e-nc-switch.is-on .t3e-nc-switch-thumb { transform: translateX(14px); }',
    '.t3e-nc-branch-picker { display: flex; min-width: 0; flex: 1 1 auto; align-items: center; justify-content: flex-end; gap: 2px; }',
    '.t3e-nc-branch-picker button { background: transparent !important; border: 0 !important; padding-inline: 4px !important; color: var(--cx-ink-2, var(--muted-foreground, #52525b)) !important; font-size: 13px !important; height: 28px !important; }',
    '.t3e-nc-branch-picker svg.lucide { display: none !important; }',
    '.t3e-nc-chevron { pointer-events: none; user-select: none; color: var(--cx-ink-3, var(--muted-foreground, #66666e)); font-size: 14px; line-height: 1; margin-left: 2px; }',
  ].join("\\n");
  document.head.prepend(st);
}

const T3_NC_SVGS = {
  cloud: { className: "t3e-nc-hero-icon", width: 44, height: 44, viewBox: "0 0 48 48", strokeWidth: "2.1", xmlns: "http://www.w3.org/2000/svg", els: [
    ["path", { d: "M16.2 35.8h15.6c4.6 0 8.2-3.4 8.2-7.8 0-3.7-2.6-6.8-6.1-7.6-.8-5.1-5.1-8.9-10.4-8.9-5.8 0-10.5 4.7-10.5 10.5 0 .4 0 .8.1 1.2-3 .9-5.1 3.6-5.1 6.8 0 3.2 2.4 5.8 5.6 5.8h2.6Z" }],
    ["path", { d: "M18.8 22.8 22.2 26l-3.4 3.2M24.8 29.2h4.4" }],
  ] },
  laptop: { className: "t3e-nc-icon", width: 15, height: 15, strokeWidth: "1.6", els: [["rect", { x: "3", y: "4", width: "18", height: "12", rx: "2" }], ["path", { d: "M2 20h20" }]] },
  remote: { className: "t3e-nc-icon", width: 15, height: 15, strokeWidth: "1.6", els: [["rect", { x: "3", y: "4", width: "18", height: "6", rx: "1.5" }], ["rect", { x: "3", y: "14", width: "18", height: "6", rx: "1.5" }], ["circle", { cx: "7", cy: "7", r: "0.8", fill: "currentColor" }], ["circle", { cx: "7", cy: "17", r: "0.8", fill: "currentColor" }]] },
  folder: { className: "t3e-nc-icon", width: 15, height: 15, strokeWidth: "1.6", els: [["path", { d: "M3 7a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" }]] },
  dots: { className: "t3e-nc-dots-icon", width: 14, height: 14, fill: "currentColor", els: [["circle", { cx: "6", cy: "12", r: "1.8" }], ["circle", { cx: "12", cy: "12", r: "1.8" }], ["circle", { cx: "18", cy: "12", r: "1.8" }]] },
  worktree: { className: "t3e-nc-icon", width: 15, height: 15, strokeWidth: "1.6", els: [["path", { d: "M4 12h6l5-6h5" }], ["path", { d: "M10 12l5 6h5" }], ["path", { d: "M17 4l3 2-3 2" }], ["path", { d: "M17 16l3 2-3 2" }]] },
  branch: { className: "t3e-nc-icon", width: 15, height: 15, strokeWidth: "1.6", els: [["circle", { cx: "6", cy: "6", r: "2.2" }], ["circle", { cx: "18", cy: "7", r: "2.2" }], ["circle", { cx: "6", cy: "18", r: "2.2" }], ["path", { d: "M6 8.2v7.6M18 9.2c0 4-3 4.8-12 4.8" }]] },
  clear: { className: "t3e-nc-clear-icon", width: 14, height: 14, viewBox: "0 0 16 16", els: [["circle", { cx: "8", cy: "8", r: "7", fill: "currentColor", fillOpacity: "0.42" }], ["path", { d: "M5.6 5.6 10.4 10.4M10.4 5.6 5.6 10.4", stroke: "var(--cx-surface, var(--background, #fff))", strokeWidth: "1.5", strokeLinecap: "round" }]] },
};

function t3NcSvg(name) {
  const s = T3_NC_SVGS[name];
  const stroked = Boolean(s.strokeWidth);
  const children = s.els.map(([tag, props], i) => (0, ${jsx}.jsx)(tag, { ...props, key: i }));
  return (0, ${jsx}[s.els.length > 1 ? "jsxs" : "jsx"])("svg", {
    className: s.className,
    width: s.width,
    height: s.height,
    viewBox: s.viewBox || "0 0 24 24",
    fill: s.fill || "none",
    ...(s.xmlns ? { xmlns: s.xmlns } : {}),
    ...(stroked ? { stroke: "currentColor", strokeWidth: s.strokeWidth, strokeLinecap: "round", strokeLinejoin: "round" } : {}),
    "aria-hidden": true,
    children: s.els.length === 1 ? children[0] : children,
  });
}

const T3NewChatCloudIcon = () => t3NcSvg("cloud");
const T3LaptopIcon = () => t3NcSvg("laptop");
const T3RemoteIcon = () => t3NcSvg("remote");
const T3FolderIcon = () => t3NcSvg("folder");
const T3DotsIcon = () => t3NcSvg("dots");
const T3WorktreeIcon = () => t3NcSvg("worktree");
const T3BranchIcon = () => t3NcSvg("branch");
const T3ClearCircleIcon = () => t3NcSvg("clear");

function T3NewChatHero({ draftId, activeProjectRef, activeProjectTitle }) {
  t3EnsureNcStyles();
  const t = ${an}();
  const projects = ${Vs}();
  const { scratchWorkspaceRootFor } = ${Qd}();
  const { environments } = ${uv}();
  const draftGroupName = ${L}((state) => (draftId ? state.getDraftSession(draftId)?.group?.name ?? null : null));
  const groupName = environments.find((env) => env.environmentId === activeProjectRef?.environmentId)?.serverConfig?.settings.threadGroupsEnabled === true ? draftGroupName : null;
  const isZh = t3NcIsZh();
  const heroRef = ${react}.useRef(null);
  const projObj = activeProjectRef === null ? null : projects.find((p) => p.environmentId === activeProjectRef.environmentId && p.id === activeProjectRef.projectId) ?? null;
  const isScratch = projObj !== null && ${Ib}(projObj, scratchWorkspaceRootFor(projObj.environmentId));
  const showProjectInTitle = !isScratch && Boolean(activeProjectTitle);

  const openProjectPicker = () => {
    const scope = heroRef.current?.closest?.("[data-chat-composer-overlay]") ?? null;
    const trigger = scope?.querySelector?.("[data-draft-project-trigger]") ?? null;
    if (trigger && typeof trigger.click === "function") trigger.click();
  };

  return (0, ${jsx}.jsxs)("div", {
    ref: heroRef,
    className: "t3e-nc-hero",
    "data-t3e-new-chat-hero": "true",
    children: [
      (0, ${jsx}.jsx)(T3NewChatCloudIcon, {}),
      showProjectInTitle
        ? (0, ${jsx}.jsxs)("h1", {
            className: "t3e-nc-hero-title",
            children: [
              isZh ? "你想让我们在 " : "What should we build in ",
              (0, ${jsx}.jsx)("button", {
                type: "button",
                className: "t3e-nc-hero-project-btn",
                "aria-label": isZh ? \`切换项目：\${activeProjectTitle}\` : \`Switch project: \${activeProjectTitle}\`,
                onClick: openProjectPicker,
                children: activeProjectTitle
              }),
              isZh ? " 中构建什么？" : "?"
            ]
          })
        : (0, ${jsx}.jsx)("h1", {
            className: "t3e-nc-hero-title",
            children: isZh ? "我们要构建什么？" : t(${message("What should we work on?")})
          }),
      groupName
        ? (0, ${jsx}.jsx)("p", { className: "t3e-nc-hero-group", children: isZh ? \`属于分组「\${groupName}」\` : \`In group \${groupName}\` })
        : null
    ]
  });
}

function T3NewChatTray(props) {
  t3EnsureNcStyles();
  const {
    draftId: n,
    activeProjectRef: r,
    activeProjectTitle: i,
    environmentId,
    threadId,
    worktreePath,
    isServerThread,
    showGitControls,
    showBranchControls,
    forceNewWorktree,
    envMode,
    onEnvModeChange,
    startFromOrigin,
    onStartFromOriginChange,
    envLocked,
    activeThreadBranchOverride,
    onActiveThreadBranchOverrideChange,
    onCheckoutPullRequestRequest,
    onComposerFocusRequest,
    availableEnvironments,
    onEnvironmentChange,
    autoEnvironmentLabel,
    onAutoEnvironment
  } = props;

  const isZh = t3NcIsZh();
  const a = ${an}();
  const o = ${Vs}();
  const { environments: allEnvs } = ${uv}();
  const primaryEnvId = ${xv}();
  const handleNewThread = ${cv}();
  const keybindings = ${y}(${Sp});
  const { scratchEnvironmentId, scratchWorkspaceRootFor, openScratchProject } = ${Qd}();

  const [envMenuOpen, setEnvMenuOpen] = ${react}.useState(false);
  const [moreOpen, setMoreOpen] = ${react}.useState(false);
  const scratchTokenRef = ${react}.useRef(null);
  const mountedRef = ${react}.useRef(true);
  const latestDraftIdRef = ${react}.useRef(n);
  latestDraftIdRef.current = n;
  const envMenuRef = ${react}.useRef(null);
  const envTriggerRef = ${react}.useRef(null);
  const moreMenuRef = ${react}.useRef(null);
  const branchPickerRef = ${react}.useRef(null);
  const moreTriggerRef = ${react}.useRef(null);

  ${react}.useEffect(() => () => {
    mountedRef.current = false;
  }, []);

  ${react}.useEffect(() => {
    if (!envMenuOpen && !moreOpen) return;
    const onDown = (ev) => {
      if (envMenuOpen && envMenuRef.current && !envMenuRef.current.contains(ev.target)) {
        setEnvMenuOpen(false);
      }
      if (moreOpen && moreMenuRef.current && !moreMenuRef.current.contains(ev.target)) {
        const branchTrigger = branchPickerRef.current?.querySelector("button[aria-expanded=true]");
        if (branchTrigger && ev.target?.closest?.('[data-slot="combobox-popup"], [data-slot="menu-popup"], [data-slot="popover-popup"], [role="listbox"]')) {
          return;
        }
        setMoreOpen(false);
      }
    };
    const onKey = (ev) => {
      if (ev.key !== "Escape") return;
      let handled = false;
      if (envMenuOpen) {
        setEnvMenuOpen(false);
        if (envMenuRef.current?.contains(ev.target)) envTriggerRef.current?.focus();
        handled = true;
      }
      if (moreOpen && !branchPickerRef.current?.querySelector("button[aria-expanded=true]")) {
        setMoreOpen(false);
        if (moreMenuRef.current?.contains(ev.target)) moreTriggerRef.current?.focus();
        handled = true;
      }
      if (handled) ev.stopPropagation();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [envMenuOpen, moreOpen]);

  const envMap = new Map(allEnvs.map(${TV}));
  const groups = ${rd}(envMap);
  const pickableGroups = ${TC}(groups);
  const multiMachine = ${wC}(groups);
  const machineMap = new Map(allEnvs.map(${wV}));
  const activeGroup = r === null ? null : groups.find((g) => g.memberProjectRefs.some((ref) => ${Rt}(ref) === ${Rt}(r))) ?? null;
  const activeProjectKey = activeGroup?.projectKey ?? "";
  const activeProjectObj = r === null ? null : o.find((p) => p.environmentId === r.environmentId && p.id === r.projectId) ?? null;
  const isScratch = activeProjectObj !== null && ${Ib}(activeProjectObj, scratchWorkspaceRootFor(activeProjectObj.environmentId));
  const hasSelectedProject = !isScratch && Boolean(i);
  const noProjectLabel = isZh ? "不在项目中工作" : "Work without a project";
  const openAddProject = () => ${addProjectDialog}({ open: "add-project", draftId: n });

  const getDraftKey = () => {
    const d = n ? ${L}.getState().getDraftSession(n) : null;
    return d ? \`\${d.environmentId}:\${d.projectId}:\${d.logicalProjectKey}\` : null;
  };

  const switchToProject = (project) => {
    if (!n) return;
    scratchTokenRef.current = null;
    if (!${switchDraftFn}(n, project)) {
      const ref = ${Rr}(project.environmentId, project.id);
      const group = ${L}.getState().getDraftSession(n)?.group;
      if (group) handleNewThread(ref, { group });
      else handleNewThread(ref);
    }
  };

  const switchToScratchOnEnv = async (targetEnvId) => {
    const resolvedEnv = targetEnvId ?? scratchEnvironmentId(r?.environmentId ?? null);
    if (!resolvedEnv) return;
    const token = Symbol("scratch");
    scratchTokenRef.current = token;
    const beforeKey = getDraftKey();
    const beforeDraftId = n;
    try {
      const scratchProj = await openScratchProject(resolvedEnv);
      if (!mountedRef.current || !scratchProj || scratchTokenRef.current !== token) return;
      if (latestDraftIdRef.current !== beforeDraftId || getDraftKey() !== beforeKey) return;
      switchToProject(scratchProj);
    } catch {
      // ignore failed scratch environment switch
    } finally {
      if (scratchTokenRef.current === token) scratchTokenRef.current = null;
    }
  };

  const scratchEnvs = allEnvs.filter((env) => scratchWorkspaceRootFor(env.environmentId) !== null);
  const rawEnvList = isScratch
    ? scratchEnvs
    : (availableEnvironments && availableEnvironments.length > 0 ? availableEnvironments : allEnvs);
  const envChoices = rawEnvList.map((env) => {
    const isLocal = env.environmentId === primaryEnvId;
    return {
      environmentId: env.environmentId,
      label: isLocal ? (isZh ? "此计算机" : "This computer") : (env.label || env.environmentId),
      isLocal
    };
  });

  const currentEnvId = environmentId || r?.environmentId || primaryEnvId;
  const fallbackEnvObj = allEnvs.find((e) => e.environmentId === currentEnvId) || null;
  const fallbackIsLocal = fallbackEnvObj ? fallbackEnvObj.environmentId === primaryEnvId : currentEnvId === primaryEnvId;
  const activeEnvInfo = envChoices.find((e) => e.environmentId === currentEnvId)
    || {
      environmentId: currentEnvId,
      label: fallbackIsLocal ? (isZh ? "此计算机" : "This computer") : (fallbackEnvObj?.label || currentEnvId),
      isLocal: fallbackIsLocal
    };
  const canSwitchEnv = !envLocked && (envChoices.length > 1 || Boolean(onAutoEnvironment));

  const effectiveEnvMode = forceNewWorktree ? "worktree" : envMode;
  const isWorktreeOn = effectiveEnvMode === "worktree";
  const worktreeDisabled = Boolean(envLocked || forceNewWorktree || (isServerThread && worktreePath !== null));
  const showBranchRow = Boolean(showBranchControls ?? showGitControls);
  const showMoreSettings = hasSelectedProject && (Boolean(showGitControls) || showBranchRow) && Boolean(environmentId) && Boolean(threadId);

  const selectProjectLabel = isZh ? "选择项目" : "Select project";
  const moreTitle = isZh ? "更多设置" : "More settings";
  const newWorktreeLabel = isZh ? "新建工作树" : "New worktree";
  const branchLabel = isZh ? "分支" : "Branch";

  return (0, ${jsx}.jsxs)("div", {
    className: "t3e-nc-tray",
    "data-t3e-new-chat-tray": "true",
    children: [
      (0, ${jsx}.jsxs)("div", {
        className: "t3e-nc-tray-left",
        children: [
          (0, ${jsx}.jsxs)("div", {
            className: "t3e-nc-rel",
            ref: envMenuRef,
            children: [
              (0, ${jsx}.jsxs)("button", {
                type: "button",
                ref: envTriggerRef,
                "aria-disabled": !canSwitchEnv || undefined,
                ...(canSwitchEnv ? { "aria-haspopup": "menu", "aria-expanded": envMenuOpen } : {}),
                className: ${Dr}("t3e-nc-env-btn", canSwitchEnv && "is-interactive", envMenuOpen && "is-open"),
                onClick: () => {
                  if (canSwitchEnv) setEnvMenuOpen((v) => !v);
                },
                title: activeEnvInfo.label,
                children: [
                  activeEnvInfo.isLocal ? (0, ${jsx}.jsx)(T3LaptopIcon, {}) : (0, ${jsx}.jsx)(T3RemoteIcon, {}),
                  (0, ${jsx}.jsx)("span", { className: "t3e-nc-trunc", children: autoEnvironmentLabel || activeEnvInfo.label })
                ]
              }),
              envMenuOpen && canSwitchEnv
                ? (0, ${jsx}.jsxs)("div", {
                    className: "t3e-nc-popover t3e-nc-env-pop",
                    role: "menu",
                    children: [
                      (0, ${jsx}.jsx)("div", {
                        className: "t3e-nc-pop-title",
                        children: isZh ? "运行环境" : "Run on"
                      }),
                      onAutoEnvironment
                        ? (0, ${jsx}.jsxs)("button", {
                            type: "button",
                            role: "menuitemradio",
                            "aria-checked": Boolean(autoEnvironmentLabel),
                            className: ${Dr}("t3e-nc-pop-item", Boolean(autoEnvironmentLabel) && "is-active"),
                            onClick: () => {
                              setEnvMenuOpen(false);
                              onAutoEnvironment();
                            },
                            children: [
                              (0, ${jsx}.jsx)(T3RemoteIcon, {}),
                              (0, ${jsx}.jsx)("span", { className: "t3e-nc-trunc", children: autoEnvironmentLabel || a(${message("Auto balance")}) })
                            ]
                          })
                        : null,
                      envChoices.map((env) =>
                        (0, ${jsx}.jsxs)(
                          "button",
                          {
                            type: "button",
                            role: "menuitemradio",
                            "aria-checked": !autoEnvironmentLabel && env.environmentId === currentEnvId,
                            className: ${Dr}("t3e-nc-pop-item", !autoEnvironmentLabel && env.environmentId === currentEnvId && "is-active"),
                            onClick: () => {
                              setEnvMenuOpen(false);
                              if (env.environmentId === currentEnvId) return;
                              if (isScratch) {
                                void switchToScratchOnEnv(env.environmentId);
                              } else if (typeof onEnvironmentChange === "function") {
                                onEnvironmentChange(env.environmentId);
                              }
                            },
                            children: [
                              env.isLocal ? (0, ${jsx}.jsx)(T3LaptopIcon, {}) : (0, ${jsx}.jsx)(T3RemoteIcon, {}),
                              (0, ${jsx}.jsx)("span", { className: "t3e-nc-pop-item-label", children: env.label }),
                              !autoEnvironmentLabel && env.environmentId === currentEnvId
                                ? (0, ${jsx}.jsx)("span", { className: "t3e-nc-check", children: "✓" })
                                : null
                            ]
                          },
                          env.environmentId
                        )
                      )
                    ]
                  })
                : null
            ]
          }),

          pickableGroups.some(${hasProjects})
            ? (0, ${jsx}.jsxs)("div", {
                className: hasSelectedProject ? "t3e-nc-proj-pill" : "t3e-nc-proj-empty",
                children: [
                  hasSelectedProject
                    ? (0, ${jsx}.jsx)("button", {
                        type: "button",
                        className: "t3e-nc-proj-clear",
                        title: noProjectLabel,
                        "aria-label": noProjectLabel,
                        onClick: (ev) => {
                          ev.stopPropagation();
                          setMoreOpen(false);
                          void switchToScratchOnEnv(null);
                        },
                        children: (0, ${jsx}.jsx)(T3ClearCircleIcon, {})
                      })
                    : (0, ${jsx}.jsx)(T3FolderIcon, {}),
                  (0, ${jsx}.jsx)(${ProjectPicker}, {
                    pickableGroups,
                    activeProjectRef: r,
                    activeProjectKey,
                    resolvedProjectTitle: i,
                    isScratchDraft: isScratch,
                    showProjectEnvironments: multiMachine,
                    primaryEnvironmentId: primaryEnvId,
                    environmentMachineById: machineMap,
                    keybindings,
                    scratchWorkspaceRootFor,
                    onSelectProject: switchToProject,
                    onOpenAddProject: openAddProject
                  })
                ]
              })
            : (0, ${jsx}.jsxs)("button", {
                type: "button",
                className: "t3e-nc-proj-empty",
                onClick: openAddProject,
                children: [
                  (0, ${jsx}.jsx)(T3FolderIcon, {}),
                  (0, ${jsx}.jsx)("span", { className: "t3e-nc-trunc", children: selectProjectLabel })
                ]
              }),

          showMoreSettings
            ? (0, ${jsx}.jsxs)("div", {
                className: "t3e-nc-rel",
                ref: moreMenuRef,
                children: [
                  (0, ${jsx}.jsx)("button", {
                    type: "button",
                    className: ${Dr}("t3e-nc-more-btn", moreOpen && "is-open"),
                    ref: moreTriggerRef,
                    "aria-label": moreTitle,
                    "aria-expanded": moreOpen,
                    title: moreTitle,
                    onClick: () => setMoreOpen((v) => !v),
                    children: (0, ${jsx}.jsx)(T3DotsIcon, {})
                  }),
                  moreOpen
                    ? (0, ${jsx}.jsxs)("div", {
                        className: "t3e-nc-popover t3e-nc-more-pop",
                        role: "dialog",
                        "aria-label": moreTitle,
                        "data-t3e-more-popover": "true",
                        children: [
                          (0, ${jsx}.jsx)("div", { className: "t3e-nc-pop-title", children: moreTitle }),
                          showGitControls && (0, ${jsx}.jsxs)("div", {
                            className: "t3e-nc-more-row",
                            onClick: () => {
                              if (!worktreeDisabled && typeof onEnvModeChange === "function") {
                                onEnvModeChange(isWorktreeOn ? "local" : "worktree");
                              }
                            },
                            children: [
                              (0, ${jsx}.jsxs)("span", {
                                className: "t3e-nc-more-label",
                                children: [
                                  (0, ${jsx}.jsx)(T3WorktreeIcon, {}),
                                  (0, ${jsx}.jsx)("span", { className: "t3e-nc-trunc", children: newWorktreeLabel })
                                ]
                              }),
                              (0, ${jsx}.jsx)("button", {
                                type: "button",
                                role: "switch",
                                "aria-label": newWorktreeLabel,
                                "aria-checked": isWorktreeOn,
                                disabled: worktreeDisabled,
                                className: ${Dr}("t3e-nc-switch", isWorktreeOn && "is-on"),
                                onClick: (ev) => {
                                  ev.stopPropagation();
                                  if (!worktreeDisabled && typeof onEnvModeChange === "function") {
                                    onEnvModeChange(isWorktreeOn ? "local" : "worktree");
                                  }
                                },
                                children: (0, ${jsx}.jsx)("span", { className: "t3e-nc-switch-thumb" })
                              })
                            ]
                          }),
                          showBranchRow && (0, ${jsx}.jsxs)("div", {
                            className: "t3e-nc-more-row t3e-nc-branch-row",
                            onClick: (ev) => {
                              if (!ev.currentTarget.contains(ev.target) || ev.target.closest?.("button")) return;
                              branchPickerRef.current?.querySelector("button")?.click();
                            },
                            children: [
                              (0, ${jsx}.jsxs)("span", {
                                className: "t3e-nc-more-label",
                                children: [
                                  (0, ${jsx}.jsx)(T3BranchIcon, {}),
                                  (0, ${jsx}.jsx)("span", { children: branchLabel })
                                ]
                              }),
                              (0, ${jsx}.jsxs)("div", {
                                className: "t3e-nc-branch-picker",
                                ref: branchPickerRef,
                                children: [
                                  (0, ${jsx}.jsx)(${IP}, {
                                    forceNewWorktree: Boolean(forceNewWorktree),
                                    className: "min-w-0 max-w-full justify-end",
                                    environmentId,
                                    threadId,
                                    ...(n ? { draftId: n } : {}),
                                    envLocked: Boolean(envLocked),
                                    effectiveEnvModeOverride: effectiveEnvMode,
                                    ...(activeThreadBranchOverride === void 0 ? {} : { activeThreadBranchOverride }),
                                    ...(onActiveThreadBranchOverrideChange ? { onActiveThreadBranchOverrideChange } : {}),
                                    startFromOrigin,
                                    onStartFromOriginChange,
                                    ...(onCheckoutPullRequestRequest ? { onCheckoutPullRequestRequest } : {}),
                                    ...(onComposerFocusRequest ? { onComposerFocusRequest } : {})
                                  }),
                                  (0, ${jsx}.jsx)("span", {
                                    className: "t3e-nc-chevron",
                                    "aria-hidden": true,
                                    children: "›"
                                  })
                                ]
                              })
                            ]
                          })
                        ]
                      })
                    : null
                ]
              })
            : null
        ]
      })
    ]
  });
}
`;
}

function apply(source, ctx) {
  const syms = extractChatSymbols(source, ctx);

  // Anchor 1: L_/R_ layout
  const lAndRRegex = /let\s+([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*)\?[`'"]pointer-events-none absolute inset-0 z-20 flex (?:items-center \[@media\(max-height:34rem\)\]:items-end|flex-col before:basis-\[[^\x60'"]+\])[`'"]:[`'"]pointer-events-none absolute inset-x-0 bottom-0 z-20 pt-1\.5 sm:pt-2[`'"],([A-Za-z_$][\w$]*)=\2\?\(0,\s*([A-Za-z_$][\w$]*)\.jsx\)\([`'"]div[`'"],\{className:[`'"]absolute inset-x-0 bottom-full[`'"],children:\(0,\s*\4\.jsx\)\([`'"]div[`'"],\{className:[`'"]pb-4 [^\x60'"]*[`'"],style:.*?,children:\(0,\s*\4\.jsx\)\(([A-Za-z_$][\w$]*),\{draftId:([A-Za-z_$][\w$]*),activeProjectRef:([A-Za-z_$][\w$]*),activeProjectTitle:([A-Za-z_$][\w$]*)\?\.title\?\?null\}\)\}\)\}\):null/;

  const lAndRMatch = source.match(lAndRRegex);
  assert(lAndRMatch, "Could not locate L_/R_ new-session layout anchor in ThreadRouteView bundle");
  const [lAndRAnchor, Pv, wu, Iv, , , draftId, activeProjectRef, activeProjectTitle] = lAndRMatch;

  // Extract toolbar props
  const toolbarPropsRegex = /forceNewWorktree:([A-Za-z_$][\w$]*)!==null,.*?environmentId:([A-Za-z_$][\w$]*)\.environmentId,.*?isServerThread:([A-Za-z_$][\w$]*),showGitControls:([A-Za-z_$][\w$]*),.*?onEnvModeChange:([A-Za-z_$][\w$]*),startFromOrigin:([A-Za-z_$][\w$]*),onStartFromOriginChange:([A-Za-z_$][\w$]*),envMode:([A-Za-z_$][\w$]*),\.\.\.([A-Za-z_$][\w$]*)\?\{activeThreadBranchOverride:([A-Za-z_$][\w$]*),onActiveThreadBranchOverrideChange:([A-Za-z_$][\w$]*)\}:\{\},envLocked:([A-Za-z_$][\w$]*),onComposerFocusRequest:([A-Za-z_$][\w$]*),\.\.\.([A-Za-z_$][\w$]*)\?\{onCheckoutPullRequestRequest:([A-Za-z_$][\w$]*)\}:\{\},\.\.\.([A-Za-z_$][\w$]*)\?\{onEnvironmentChange:([A-Za-z_$][\w$]*)\}:\{\},autoEnvironmentLabel:([A-Za-z_$][\w$]*),onAutoEnvironment:[A-Za-z_$][\w$]*&&![A-Za-z_$][\w$]*&&([A-Za-z_$][\w$]*)&&([A-Za-z_$][\w$]*)\.loadBalancingEnabled\?([A-Za-z_$][\w$]*):void 0,availableEnvironments:([A-Za-z_$][\w$]*),.*environmentId:([A-Za-z_$][\w$]*),runtimeMode:/;

  const tbMatch = source.match(toolbarPropsRegex);
  assert(tbMatch, "Could not extract toolbar props from ThreadRouteView bundle");
  const [, Cr, Kr, Gr, um, Mg, am, Pg, rm, Xp, im, nm, Ls, Qd, Xi, ss, Rs, Xd, qd, Zo, Bs, Kd, Xo, iFallback] = tbMatch;

  const branchFlag = source.match(/showGitControls:[\w$]+,showBranchControls:([\w$]+),/)?.[1];
  assert(branchFlag, "Could not extract the branch controls flag from the chat bundle");

  const lAndRReplacement =
    `let ${Pv}=${wu}?\`pointer-events-none absolute inset-0 z-20 flex flex-col justify-between\`:\`pointer-events-none absolute inset-x-0 bottom-0 z-20 pt-1.5 sm:pt-2\`,` +
    `${Iv}=${wu}?(0,${syms.jsx}.jsx)(T3NewChatTray,{` +
    `draftId:${draftId},activeProjectRef:${activeProjectRef},activeProjectTitle:${activeProjectTitle}?.title??null,` +
    `environmentId:${Kr}?.environmentId??${iFallback},threadId:${Kr}?.id??null,worktreePath:${Kr}?.worktreePath??null,` +
    `isServerThread:${Gr},showGitControls:${um},showBranchControls:${branchFlag},forceNewWorktree:${Cr}!==null,` +
    `envMode:${rm},onEnvModeChange:${Mg},startFromOrigin:${am},onStartFromOriginChange:${Pg},envLocked:${Ls},` +
    `...${Xp}?{activeThreadBranchOverride:${im},onActiveThreadBranchOverrideChange:${nm}}:{},` +
    `...${Xi}?{onCheckoutPullRequestRequest:${ss}}:{},` +
    `onComposerFocusRequest:${Qd},availableEnvironments:${Xo},` +
    `...${Rs}?{onEnvironmentChange:${Xd}}:{},` +
    `autoEnvironmentLabel:${qd},` +
    `onAutoEnvironment:${draftId}&&!${Ls}&&${Zo}&&${Bs}.loadBalancingEnabled?${Kd}:void 0` +
    `}):null`;

  // Anchor 2: overlay
  const overlayRegex = /([A-Za-z_$][\w$]*)=\(0,\s*([A-Za-z_$][\w$]*)\.jsx\)\([`'"]div[`'"],\{(\.\.\.([A-Za-z_$][\w$]*),ref:([A-Za-z_$][\w$]*),inert:([A-Za-z_$][\w$]*),"data-chat-composer-overlay":[`'"]true[`'"],className:[A-Za-z_$][\w$]*,children:([A-Za-z_$][\w$]*))\}\)/;
  const overlayMatch = source.match(overlayRegex);
  assert(overlayMatch, "Could not locate av composer overlay anchor in ThreadRouteView bundle");
  const [avOverlayAnchor, ny, , , Mv, Nv, An, ey] = overlayMatch;

  const avOverlayReplacement =
    `${ny}=(0,${syms.jsx}.jsxs)(\`div\`,{...${Mv},ref:${Nv},inert:${An},"data-chat-composer-overlay":\`true\`,"data-t3e-new-chat-layout":${wu}?\`true\`:void 0,className:${Pv},children:[${wu}?(0,${syms.jsx}.jsx)(T3NewChatHero,{draftId:${draftId},activeProjectRef:${activeProjectRef},activeProjectTitle:${activeProjectTitle}?.title??null}):null,${ey}]})`;

  // Anchor 3: permissions trailing
  const permRegex = /\.\.\.([A-Za-z_$][\w$]*)\?\{\}:\{trailing:\(0,\s*[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{environmentId:[A-Za-z_$][\w$]*,runtimeMode:[^}]*\}\)\}/;
  const permMatch = source.match(permRegex);
  assert(permMatch, "Could not locate trailing permissions anchor in ThreadRouteView bundle");
  const [hpTrailingPermAnchor, GrPerm] = permMatch;

  // Anchor 4: Notice and stack
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const jsxEsc = escapeRe(syms.jsx);
  const noticePattern = /([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*)&&([A-Za-z_$][\w$]*)\.length>0\?\(0,\s*([A-Za-z_$][\w$]*)\.jsx\)\([`'"]div[`'"],\{className:[`'"]absolute inset-x-0 top-full flex flex-col gap-1 pt-4 \[@media\(max-height:34rem\)\]:static[`'"],children:\(0,\s*[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{items:[A-Za-z_$][\w$]*,detached:!0\}\)\}\):null,([A-Za-z_$][\w$]*)\[(\d+)\]=([A-Za-z_$][\w$]*),\6\[(\d+)\]=([A-Za-z_$][\w$]*),\6\[(\d+)\]=([A-Za-z_$][\w$]*)\):[A-Za-z_$][\w$]*=\6\[\11\];/;
  const nMatch = source.match(noticePattern);
  assert(nMatch, "Could not locate notice below-composer anchor in ThreadRouteView bundle");
  const [nFull, Yv, , Xh, , fy, memoArr, slot1Idx, slot1Var, slot2Idx, slot2Var, slotYv] = nMatch;

  const memoArrEsc = escapeRe(memoArr);
  const yvEsc = escapeRe(Yv);
  const relPattern = new RegExp(`let\\s+([A-Za-z_$][\\w$]*);${memoArrEsc}\\[(\\d+)\\]!==([A-Za-z_$][\\w$]*)\\|\\|${memoArrEsc}\\[(\\d+)\\]!==${yvEsc}\\?\\(\\1=\\(0,\\s*${jsxEsc}\\.jsxs?\\)\\([\`'"]div[\`'"],\\{className:[\`'"]relative[\`'"],children:\\[\\3,${yvEsc}\\]\\}\\),${memoArrEsc}\\[\\2\\]=\\3,${memoArrEsc}\\[\\4\\]=${yvEsc},${memoArrEsc}\\[(\\d+)\\]=\\1\\):\\1=${memoArrEsc}\\[\\5\\];`);
  const rMatch = source.match(relPattern);
  assert(rMatch, "Could not locate relative wrapper block in ThreadRouteView bundle");
  const [rFull, Xv, slotJv, Jv, slotYvInRel, slotXv] = rMatch;

  const stackPattern = new RegExp(`let\\s+([A-Za-z_$][\\w$]*);${memoArrEsc}\\[(\\d+)\\]!==([A-Za-z_$][\\w$]*)\\|\\|${memoArrEsc}\\[(\\d+)\\]!==([A-Za-z_$][\\w$]*)\\?\\(\\1=\\(0,\\s*${jsxEsc}\\.jsxs?\\)\\([\`'"]div[\`'"],\\{"data-chat-composer-stack":[\`'"]true[\`'"],className:[\`'"]group\\/composer-stack pointer-events-auto relative z-10 mx-auto w-full max-w-\\(--chat-content-max-width\\)[\`'"],children:\\[\\3,\\5\\]\\}\\),${memoArrEsc}\\[\\2\\]=\\3,${memoArrEsc}\\[\\4\\]=\\5,${memoArrEsc}\\[(\\d+)\\]=\\1\\):\\1=${memoArrEsc}\\[\\6\\];`);
  const sMatch = source.match(stackPattern);
  assert(sMatch, "Could not locate stack block in ThreadRouteView bundle");
  const [sFull, stackVar, slotIv, , slotQv, Qv, slotStack] = sMatch;

  const nRep = `${Yv}=${wu}&&${Xh}.length>0?(0,${syms.jsx}.jsx)(\`div\`,{className:\`mb-2.5 flex flex-col gap-1.5\`,children:(0,${syms.jsx}.jsx)(${fy},{items:${Xh},detached:!0})}):null,${memoArr}[${slot1Idx}]=${slot1Var},${memoArr}[${slot2Idx}]=${slot2Var},${memoArr}[${slotYv}]=${Yv}):${Yv}=${memoArr}[${slotYv}];`;
  const rRep = `let ${Xv};${memoArr}[${slotJv}]!==${Jv}?(${Xv}=(0,${syms.jsx}.jsx)(\`div\`,{className:\`relative\`,children:${Jv}}),${memoArr}[${slotJv}]=${Jv},${memoArr}[${slotXv}]=${Xv}):${Xv}=${memoArr}[${slotXv}];`;
  const sRep = `let ${stackVar};${memoArr}[${slotIv}]!==${Iv}||${memoArr}[${slotQv}]!==${Qv}||${memoArr}[${slotYvInRel}]!==${Yv}?(${stackVar}=(0,${syms.jsx}.jsxs)(\`div\`,{"data-chat-composer-stack":\`true\`,className:\`group/composer-stack pointer-events-auto relative z-10 mx-auto w-full max-w-(--chat-content-max-width)\`,children:[${Yv},${Iv},${Qv}]}),${memoArr}[${slotIv}]=${Iv},${memoArr}[${slotQv}]=${Qv},${memoArr}[${slotYvInRel}]=${Yv},${memoArr}[${slotStack}]=${stackVar}):${stackVar}=${memoArr}[${slotStack}];`;

  let patched = source
    .replace(lAndRAnchor, () => lAndRReplacement)
    .replace(avOverlayAnchor, () => avOverlayReplacement)
    .replace(nFull, () => nRep)
    .replace(rFull, () => rRep)
    .replace(sFull, () => sRep);

  if (ctx?.isEnabled?.("usage-rings")) {
    patched = patched.replace(hpTrailingPermAnchor, () => `...${GrPerm}?{}:{trailing:null}`);
  }

  const injected = buildInjectedComponents(syms, source.includes("$_tree:"), source);
  ctx?.recordInjectedCode?.(injected);

  return patched + "\n" + injected + "\n";
}

module.exports = {
  id: ID,
  name: "新建对话 ChatGPT 吸底布局与环境/项目/分支托盘",
  marker: MARKER,
  legacyMarkers: LEGACY_MARKERS,
  targetRegex: THREAD_ROUTE.preferredRegex,
  targetSpec: THREAD_ROUTE,
  originalHash: ORIGINAL_HASH,
  knownHashes: KNOWN_HASHES,
  apply,
};
