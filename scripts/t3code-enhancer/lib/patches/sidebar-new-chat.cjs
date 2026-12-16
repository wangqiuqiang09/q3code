"use strict";

const assert = require("node:assert/strict");
const { findUniqueFunction } = require("../js-ast.cjs");
const { APP_SHELL } = require("../resolver.cjs");

const ID = "sidebar-new-chat";
const MARKER = "T3_SIDEBAR_NEW_CHAT_V8";
const LEGACY_MARKERS = Array.from({ length: 7 }, (_, index) => "T3_SIDEBAR_NEW_CHAT_V" + (index + 1));
const ORIGINAL_HASH = "698f518c3b5e77d2b5ed8c286182eeb3758298e88fb5e8ec88dc7c72616b04b2";
const KNOWN_HASHES = [];

function apply(source, ctx) {
  const fn = findUniqueFunction(
    source,
    (_fn, src) => src.includes("Clear thread search") && src.includes("sidebar-thread-search-results"),
    "sidebar-header",
    ctx?.getTokens?.()
  );

  const src = fn.source;

  const jsxMatch = src.match(/\(0,\s*([A-Za-z_$][\w$]*)\.jsx[s]?\)\(/);
  assert(jsxMatch, "Could not extract jsx identifier from sidebar function");
  const jsx = jsxMatch[1];

  const searchIconMatch = src.match(/\(0,\s*[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{className:[`'"]size-4 shrink-0 text-\(--sidebar-icon-color\)[`'"]\}/);
  assert(searchIconMatch, "Could not extract searchIcon from sidebar function");
  const searchIcon = searchIconMatch[1];

  const inputMatch = src.match(/\(0,\s*[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{ref:[A-Za-z_$][\w$]*,nativeInput:!0,type:[`'"]search[`'"]/);
  assert(inputMatch, "Could not extract inputComp from sidebar function");
  const inputComp = inputMatch[1];

  const clearBtnMatch = src.match(/\(0,\s*[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{type:[`'"]button[`'"],size:[`'"]icon-micro[`'"],variant:[`'"]ghost-muted[`'"].*?children:\(0,\s*[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{className:[`'"]size-3[`'"]\}/);
  assert(clearBtnMatch, "Could not extract btnComp and clearIcon from sidebar function");
  const btnComp = clearBtnMatch[1];
  const clearIcon = clearBtnMatch[2];

  let newChatIcon = null;
  const newChatInlineMatch = src.match(/onClick:[A-Za-z_$][\w$]*,children:\(0,\s*[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{\}\)/);
  if (newChatInlineMatch) {
    newChatIcon = newChatInlineMatch[1];
  } else {
    const newChatChildVarMatch = src.match(/label:[A-Za-z_$][\w$]*,tooltip:[A-Za-z_$][\w$]*,disabled:[A-Za-z_$][\w$]*,onClick:[A-Za-z_$][\w$]*,children:([A-Za-z_$][\w$]*)/);
    if (newChatChildVarMatch) {
      const childVar = newChatChildVarMatch[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const childDefMatch = src.match(new RegExp(`\\b${childVar}=\\(0,\\s*[A-Za-z_$][\\w$]*\\.jsx\\)\\(([A-Za-z_$][\\w$]*),\\{\\}\\)`));
      if (childDefMatch) newChatIcon = childDefMatch[1];
    }
  }
  if (!newChatIcon) {
    const allEmptyJsx = [...src.matchAll(/\(0,\s*[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{\}\)/g)];
    if (allEmptyJsx.length) newChatIcon = allEmptyJsx[allEmptyJsx.length - 1][1];
  }
  assert(newChatIcon, "Could not extract newChatIcon from sidebar function");

  const tFnMatch = src.match(/onClearSearch:[A-Za-z_$][\w$]*\}=[A-Za-z_$][\w$]*,[A-Za-z_$][\w$]*=([A-Za-z_$][\w$]*)\(\)/);
  assert(tFnMatch, "Could not extract tFn from sidebar function");
  const tFn = tFnMatch[1];

  const isGtReact = src.includes("$_hash");
  let recentSpec = null;
  if (src.includes("Recent searches")) {
    const recentVarMatch = src.match(/([A-Za-z_$][\w$]*)\.queries\.length>0/);
    const recentVarEsc = recentVarMatch ? recentVarMatch[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : null;
    const recentHookMatch = recentVarEsc
      ? src.match(new RegExp(`[,;\\s]${recentVarEsc}=([A-Za-z_$][\\w$]*)\\(\\)`))
      : null;
    const recentMenuMatch = src.match(
      /\.queries\.length>0\?\(0,[A-Za-z_$][\w$]*\.jsxs\)\(([A-Za-z_$][\w$]*),\{children:\[\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{render:\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{size:[`'"]icon-micro[`'"],variant:[`'"]ghost-muted[`'"],"aria-label":[\s\S]*?Recent searches[\s\S]*?\}\),children:\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{className:[`'"]size-3[`'"]\}\)\}\),\(0,[A-Za-z_$][\w$]*\.jsxs\)\(([A-Za-z_$][\w$]*),\{align:[`'"]end[`'"],finalFocus:[A-Za-z_$][\w$]*,children:\[[A-Za-z_$][\w$]*\.queries\.map\([A-Za-z_$][\w$]*=>\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{onClick:\(\)=>[A-Za-z_$][\w$]*\([A-Za-z_$][\w$]*\),children:\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{(?:dir:([A-Za-z_$][\w$]*)\([A-Za-z_$][\w$]*\),)?children:[A-Za-z_$][\w$]*\}\)\},[A-Za-z_$][\w$]*\)\),\(0,[A-Za-z_$][\w$]*\.jsx\)\(([A-Za-z_$][\w$]*),\{\}\)[\s\S]*?\)/
    );
    if (recentHookMatch && recentMenuMatch) {
      recentSpec = {
        hook: recentHookMatch[1],
        Menu: recentMenuMatch[1],
        MenuTrigger: recentMenuMatch[2],
        Btn: recentMenuMatch[3],
        HistoryIcon: recentMenuMatch[4],
        MenuPopup: recentMenuMatch[5],
        MenuItem: recentMenuMatch[6],
        MenuLabel: recentMenuMatch[7],
        DirFn: recentMenuMatch[8] || null,
        MenuSep: recentMenuMatch[9],
      };
    }
    assert(
      recentSpec,
      "Could not extract the host 'Recent searches' menu; refusing to silently drop it"
    );
  }

  const recentNode = recentSpec
    ? `(0,${jsx}.jsxs)(${recentSpec.Menu},{children:[(0,${jsx}.jsx)(${recentSpec.MenuTrigger},{render:(0,${jsx}.jsx)(${recentSpec.Btn},{size:"icon-micro",variant:"ghost-muted","aria-label":_t3eMsg({$_hash:"ec7b0cdfbad3781b",$_tree:"Recent searches"},"Recent searches",null,"最近搜索","Recent searches")}),children:(0,${jsx}.jsx)(${recentSpec.HistoryIcon},{className:"size-3"})}),(0,${jsx}.jsxs)(${recentSpec.MenuPopup},{align:"end",finalFocus:_t3eSearchRef,children:[_t3eRecent.queries.map((_t3eQ)=>(0,${jsx}.jsx)(${recentSpec.MenuItem},{onClick:()=>_t3eOnSearchQueryChange(_t3eQ),children:(0,${jsx}.jsx)(${recentSpec.MenuLabel},{${recentSpec.DirFn ? `dir:${recentSpec.DirFn}(_t3eQ),` : ""}children:_t3eQ})},_t3eQ)),(0,${jsx}.jsx)(${recentSpec.MenuSep},{}),(0,${jsx}.jsx)(${recentSpec.MenuItem},{onClick:()=>{_t3eOnSearchQueryChange("");_t3eRecent.clear()},children:(0,${jsx}.jsx)(${recentSpec.MenuLabel},{children:_t3eMsg({$_hash:"864ca44018ff0359",$_tree:"Clear search history"},"Clear search history",null,"清除搜索历史","Clear search history")})})]})]})`
    : "null";

  const listRegex = /className:`flex-1`,role:`presentation`,children:\[([A-Za-z_$][\w$]*),([A-Za-z_$][\w$]*),([A-Za-z_$][\w$]*)\]/g;
  const listMatches = [...source.matchAll(listRegex)];
  assert.equal(listMatches.length, 1, "Could not uniquely locate sidebar thread-list group");
  const listAnchor = listMatches[0][0];

  const replacement = `/* ${MARKER} */
function t3EnsureSbStyles() {
  if (typeof document === "undefined" || !document.head || typeof document.createElement !== "function" || document.getElementById("t3e-sb-styles")) return;
  const st = document.createElement("style");
  st.id = "t3e-sb-styles";
  st.textContent = [
    '[data-slot="sidebar-group"]:has(> [data-t3e-sidebar-header="true"]) { padding-bottom: 2px !important; margin-bottom: 0 !important; }',
    '[data-t3e-sidebar-thread-list][data-slot="sidebar-group"] { padding-block-start: 0 !important; }',
    '.t3e-sb-header { display: flex; flex-direction: column; gap: 3px; padding-bottom: 0; margin-bottom: 0; }',
    '.t3e-sb-topbar { display: flex; align-items: center; justify-content: space-between; gap: 4px; min-height: 32px; }',
    '.t3e-sb-actions { display: flex; align-items: center; gap: 2px; flex-shrink: 0; }',
    '.t3e-sb-actions button { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 8px; }',
    '.t3e-sb-search-box { display: flex; flex: 1 1 auto; min-width: 0; height: 32px; align-items: center; gap: 8px; border-radius: 8px; padding: 0 8px 0 10px; font-size: 13px; line-height: 20px; color: var(--cx-ink-2, var(--muted-foreground, #52525b)); background: transparent; transition: background-color 140ms ease, box-shadow 140ms ease, color 140ms ease; }',
    '.t3e-sb-search-box:hover { background: var(--cx-hover, var(--accent, rgba(127, 127, 127, 0.1))); color: var(--cx-ink-1, var(--foreground, #0d0d0d)); }',
    '.t3e-sb-search-box:focus-within { background: var(--cx-hover, var(--accent, rgba(127, 127, 127, 0.1))); color: var(--cx-ink-1, var(--foreground, #0d0d0d)); box-shadow: inset 0 0 0 1px var(--cx-line, var(--border, rgba(127, 127, 127, 0.22))); }',
    '.t3e-sb-search-box [data-slot="input-control"] { border: 0 !important; background: transparent !important; box-shadow: none !important; border-radius: 0 !important; }',
    '.t3e-sb-search-box [data-slot="input-control"]::before { display: none !important; content: none !important; }',
    '.t3e-sb-search-box [data-slot="input-control"]:focus-within { background: transparent !important; box-shadow: none !important; }',
    '.t3e-new-chat-btn { display: flex; align-items: center; gap: 8px; width: 100%; height: 32px; padding: 0 10px; border: 0; border-radius: 8px; background: transparent; color: var(--cx-ink-1, var(--foreground, #0d0d0d)); font-size: 13px; line-height: 20px; font-weight: 400; text-align: left; cursor: pointer; transition: background-color 140ms ease, color 140ms ease; }',
    '.t3e-new-chat-btn:hover { background: var(--cx-hover, var(--accent, rgba(127, 127, 127, 0.1))); }',
    '.t3e-new-chat-btn:active { background: var(--cx-selected, var(--accent, rgba(127, 127, 127, 0.16))); }',
    '.t3e-new-chat-btn:disabled { pointer-events: none; opacity: 0.5; }',
    '.t3e-new-chat-icon { width: 15px !important; height: 15px !important; flex-shrink: 0; color: var(--cx-ink-2, var(--muted-foreground, #52525b)); }',
    '.t3e-new-chat-label { min-width: 0; flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.t3e-new-chat-kbd { flex-shrink: 0; font-size: 12px; color: var(--cx-ink-3, var(--muted-foreground, #71717a)); opacity: 0; transition: opacity 140ms ease; }',
    '.t3e-new-chat-btn:hover .t3e-new-chat-kbd { opacity: 0.78; }',
  ].join("\\n");
  document.head.prepend(st);
}
function ${fn.name}(_t3eProps){
  t3EnsureSbStyles();
  const {
    hasProjects: _t3eHasProjects,
    projectScope: _t3eProjectScope,
    onNewThread: _t3eOnNewThread,
    newThreadDisabled: _t3eNewThreadDisabled,
    newThreadShortcutLabel: _t3eShortcut,
    newThreadInProjectShortcutLabel: _t3eProjectShortcut,
    showNewThreadInProjectHint: _t3eShowShiftHint,
    searchInputRef: _t3eSearchRef,
    searchQuery: _t3eSearchQuery,
    onSearchQueryChange: _t3eOnSearchQueryChange,
    onSearchKeyDown: _t3eOnSearchKeyDown,
    isSearching: _t3eIsSearching,
    searchResultCount: _t3eSearchCount,
    activeSearchResultIndex: _t3eActiveResultIdx,
    onClearSearch: _t3eOnClearSearch
  } = _t3eProps;
  const _t3eT = ${tFn}();
  const _t3eRecent = ${recentSpec ? `${recentSpec.hook}()` : "null"};
  const isZh = typeof document !== "undefined" && /^zh/i.test(document.documentElement?.lang || (typeof navigator !== "undefined" ? navigator.language : "") || "");
  const _t3eMsg = (gtDesc, legacyKey, vars, fallbackZh, fallbackEn) => {
    let out = "";
    try {
      out = vars ? _t3eT(${isGtReact ? "gtDesc" : "legacyKey"}, vars) : _t3eT(${isGtReact ? "gtDesc" : "legacyKey"});
    } catch {}
    if (typeof out === "string" && out.trim()) return out;
    return isZh ? fallbackZh : fallbackEn;
  };
  const newChatLabel = isZh ? "新聊天" : "New chat";
  const searchPlaceholder = _t3eMsg({ $_hash: "a0fc44bac27fef26", $_tree: "Search", context: "search field placeholder" }, "Search", null, "搜索", "Search");
  const searchAriaLabel = _t3eMsg({ $_hash: "8b479a8cc85ec5d8", $_tree: "Search threads" }, "Search threads", null, "搜索会话", "Search threads");
  const clearSearchLabel = _t3eMsg({ $_hash: "fb3e47fd490abb12", $_tree: "Clear thread search" }, "Clear thread search", null, "清除搜索", "Clear thread search");
  const hasResults = _t3eIsSearching && _t3eSearchCount > 0;
  const hasActiveResult = hasResults && typeof _t3eActiveResultIdx === "number" && _t3eActiveResultIdx >= 0 && _t3eActiveResultIdx < _t3eSearchCount;

  const handleNewChatClick = (ev) => {
    _t3eOnNewThread?.(ev);
  };

  const baseTitle = _t3eShortcut
    ? _t3eMsg({ $_hash: "689aaab6a2ebc383", $_tree: ["New thread (", ["shortcut"], ")"] }, "New thread ({shortcut})", { shortcut: _t3eShortcut }, newChatLabel + " (" + _t3eShortcut + ")", "New thread (" + _t3eShortcut + ")")
    : newChatLabel;
  const shiftHint = _t3eShowShiftHint
    ? (_t3eProjectShortcut
        ? _t3eMsg({ $_hash: "dc86c8aff6df73a3", $_tree: ["New thread in current project: Shift+click (", ["shortcut"], ")"] }, "New thread in current project: Shift+click ({shortcut})", { shortcut: _t3eProjectShortcut }, "在当前项目新建: Shift+点击 (" + _t3eProjectShortcut + ")", "New thread in current project: Shift+click (" + _t3eProjectShortcut + ")")
        : _t3eMsg({ $_hash: "632c589328065f7f", $_tree: "New thread in current project: Shift+click" }, "New thread in current project: Shift+click", null, "在当前项目新建: Shift+点击", "New thread in current project: Shift+click"))
    : null;
  const newChatTitle = shiftHint ? baseTitle + " · " + shiftHint : baseTitle;
  const _t3eRecentNode = _t3eRecent && Array.isArray(_t3eRecent.queries) && _t3eRecent.queries.length > 0
    ? ${recentNode}
    : null;

  return (0, ${jsx}.jsxs)("div", {
    className: "t3e-sb-header",
    "data-t3e-sidebar-header": "true",
    children: [
      (0, ${jsx}.jsxs)("div", {
        className: "t3e-sb-topbar",
        children: [
          (0, ${jsx}.jsxs)("div", {
            className: "t3e-sb-search-box",
            children: [
              (0, ${jsx}.jsx)(${searchIcon}, { className: "size-4 shrink-0 text-(--sidebar-icon-color)", "aria-hidden": true }),
              (0, ${jsx}.jsx)(${inputComp}, {
                ref: _t3eSearchRef,
                nativeInput: true,
                type: "search",
                value: _t3eSearchQuery,
                onChange: (ev) => _t3eOnSearchQueryChange(ev.currentTarget.value),
                onKeyDown: _t3eOnSearchKeyDown,
                placeholder: searchPlaceholder,
                "aria-label": searchAriaLabel,
                role: "combobox",
                "aria-autocomplete": "list",
                "aria-expanded": hasResults,
                "aria-controls": hasResults ? "sidebar-thread-search-results" : void 0,
                "aria-activedescendant": hasActiveResult ? \`sidebar-thread-search-result-\${_t3eActiveResultIdx}\` : void 0,
                className: "min-w-0 flex-1"
              }),
              _t3eRecentNode,
              _t3eIsSearching
                ? (0, ${jsx}.jsx)(${btnComp}, {
                    type: "button",
                    size: "icon-micro",
                    variant: "ghost-muted",
                    className: "shrink-0",
                    "aria-label": clearSearchLabel,
                    onClick: () => {
                      _t3eOnClearSearch();
                      _t3eSearchRef?.current?.focus?.();
                    },
                    children: (0, ${jsx}.jsx)(${clearIcon}, { className: "size-3", "aria-hidden": true })
                  })
                : null
            ]
          }),
          _t3eHasProjects
            ? (0, ${jsx}.jsx)("div", {
                className: "t3e-sb-actions",
                children: _t3eProjectScope
              })
            : null
        ]
      }),
      (0, ${jsx}.jsxs)("button", {
        type: "button",
        disabled: _t3eNewThreadDisabled,
        onClick: handleNewChatClick,
        title: newChatTitle,
        "aria-label": newChatLabel,
        className: "t3e-new-chat-btn",
        children: [
          (0, ${jsx}.jsx)(${newChatIcon}, { className: "t3e-new-chat-icon", "aria-hidden": true }),
          (0, ${jsx}.jsx)("span", { className: "t3e-new-chat-label", children: newChatLabel }),
          _t3eShortcut
            ? (0, ${jsx}.jsx)("span", {
                className: "t3e-new-chat-kbd",
                "aria-hidden": true,
                children: _t3eShortcut
              })
            : null
        ]
      })
    ]
  });
}
`;

  ctx?.recordInjectedCode?.(replacement);

  return (source.slice(0, fn.start) + replacement + source.slice(fn.end))
    .replace(listAnchor, () => '"data-t3e-sidebar-thread-list":!0,' + listAnchor);
}

module.exports = {
  id: ID,
  name: "侧边栏常驻搜索框与「新聊天」独立入口",
  marker: MARKER,
  legacyMarkers: LEGACY_MARKERS,
  targetRegex: APP_SHELL.preferredRegex,
  targetSpec: APP_SHELL,
  originalHash: ORIGINAL_HASH,
  knownHashes: KNOWN_HASHES,
  apply,
};
