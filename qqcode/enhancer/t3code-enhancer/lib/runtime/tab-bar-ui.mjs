/**
 * External ESM runtime for workspace tab bar controls, new tab pill, launcher, and drag tear-off.
 * Pure ES module with ZERO minified host dependencies.
 */

export function tabDroppedOutside(bar, startY, endY) {
  return Math.abs(endY - startY) >= 24 && (endY < bar.top - 16 || endY > bar.bottom + 16);
}

function t3WpIsZh() {
  return typeof document !== "undefined" && /^zh/i.test(document.documentElement?.lang || (typeof navigator !== "undefined" ? navigator.language : "") || "");
}

const LAUNCHER_IDS = {
  B: "browser", T: "terminal", F: "files", D: "diff", M: "device", S: "side-chat",
  P: "pull-request", L: "linked-items"
};
const LAUNCHER_ORDER = Object.values(LAUNCHER_IDS);

function t3EnsureTabBarStyles() {
  if (typeof document === "undefined" || !document.head || typeof document.createElement !== "function" || document.getElementById("t3e-tabbar-styles")) return;
  const st = document.createElement("style");
  st.id = "t3e-tabbar-styles";
  st.textContent = [
    ".t3e-new-tab-add { position: sticky !important; right: 0 !important; z-index: 2 !important; flex-shrink: 0 !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; width: 28px !important; height: 28px !important; padding: 0 !important; border-radius: 8px !important; color: var(--cx-ink-2, var(--muted-foreground, #52525b)) !important; background: var(--cx-surface, var(--background, transparent)) !important; box-shadow: -4px 0 6px -2px var(--cx-surface, var(--background, transparent)) !important; cursor: pointer !important; transition: background-color 140ms ease, color 140ms ease !important; }",
    ".t3e-new-tab-add:hover { background: var(--cx-hover, var(--accent, rgba(127, 127, 127, 0.1))) !important; color: var(--cx-ink-1, var(--foreground, #0d0d0d)) !important; }",
    ".t3e-new-tab-add svg { width: 15px !important; height: 15px !important; stroke-width: 1.55px !important; }",
    ".t3e-new-tab-pill { position: relative; display: inline-flex; flex: 0 1 124px; align-items: center; height: 28px; min-width: 42px !important; max-width: 152px !important; padding: 0 8px 0 4px !important; gap: 3px !important; border: 0; border-radius: 8px; font-size: 13px; line-height: 20px; font-weight: 400; color: var(--cx-ink-2, var(--muted-foreground, #52525b)); background: transparent; overflow: hidden; transition: background-color 140ms ease, color 140ms ease; -webkit-app-region: no-drag; }",
    '.t3e-new-tab-pill[data-active-tab="true"] { background: var(--cx-selected, var(--accent, rgba(127, 127, 127, 0.14))); color: var(--cx-ink-1, var(--foreground, #0d0d0d)); font-weight: 500; }',
    '.t3e-new-tab-pill[data-active-tab="false"]:hover { background: var(--cx-hover, var(--accent, rgba(127, 127, 127, 0.08))); color: var(--cx-ink-1, var(--foreground, #0d0d0d)); }',
    ".t3e-new-tab-main { display: inline-flex; flex: 1 1 auto; min-width: 0; height: 100%; align-items: center; gap: 5px; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; }",
    ".t3e-new-tab-close { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 20px; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--cx-ink-3, var(--muted-foreground, #71717a)); cursor: pointer; transition: background-color 140ms ease, color 140ms ease; }",
    ".t3e-new-tab-close svg { width: 12px; height: 12px; flex-shrink: 0; }",
    ".t3e-new-tab-close:hover { background: var(--cx-hover, var(--accent, rgba(127, 127, 127, 0.1))); color: var(--cx-ink-1, var(--foreground, #0d0d0d)); }",
    ".t3e-launcher-root { display: flex; flex: 1 1 0%; min-height: 0; min-width: 0; align-items: center; justify-content: center; overflow-y: auto; padding: 24px 28px calc(var(--workspace-topbar-height, 38px) + 28px); outline: none; container-type: inline-size; }",
    ".t3e-launcher-inner { display: flex; flex-direction: column; width: 100%; max-width: 580px; gap: 32px; }",
    ".t3e-launcher-search { display: flex; align-items: center; gap: 10px; width: 100%; height: 50px; padding: 0 22px; border-radius: 20px; border: 1px solid var(--cx-line, var(--border, rgba(127, 127, 127, 0.22))); background: var(--cx-surface, var(--background, #ffffff)); box-shadow: 0 2px 10px rgba(0, 0, 0, 0.035); transition: border-color 150ms ease, box-shadow 150ms ease; }",
    ".dark .t3e-launcher-search { box-shadow: 0 2px 12px rgba(0, 0, 0, 0.24); }",
    ".t3e-launcher-search:focus-within { border-color: rgba(0, 0, 0, 0.28); box-shadow: 0 3px 16px rgba(0, 0, 0, 0.075), 0 0 0 2px rgba(0, 0, 0, 0.055); }",
    ".dark .t3e-launcher-search:focus-within { border-color: rgba(255, 255, 255, 0.30); box-shadow: 0 3px 16px rgba(0, 0, 0, 0.36), 0 0 0 2px rgba(255, 255, 255, 0.08); }",
    ".t3e-launcher-search-icon { flex-shrink: 0; color: var(--cx-ink-3, var(--muted-foreground, #71717a)); }",
    ".t3e-launcher-input { flex: 1 1 auto; min-width: 0; border: 0; background: transparent; color: var(--cx-ink-1, var(--foreground, #0d0d0d)); font-size: 14px; line-height: 20px; outline: none; }",
    ".t3e-launcher-input::placeholder { color: var(--cx-ink-4, var(--muted-foreground, #a1a1aa)); }",
    ".t3e-launcher-clear { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border: 0; border-radius: 999px; background: var(--cx-hover, var(--accent, rgba(127, 127, 127, 0.1))); color: var(--cx-ink-2, var(--muted-foreground, #52525b)); font-size: 14px; cursor: pointer; }",
    ".t3e-launcher-clear:hover { background: var(--cx-selected, var(--accent, rgba(127, 127, 127, 0.16))); color: var(--cx-ink-1, var(--foreground, #0d0d0d)); }",
    ".t3e-launcher-section { display: flex; flex-direction: column; gap: 12px; }",
    ".t3e-launcher-sec-hdr { display: flex; align-items: center; justify-content: space-between; padding: 0 2px; }",
    ".t3e-launcher-sec-title { font-size: 13px; font-weight: 400; line-height: 20px; color: var(--cx-ink-3, var(--muted-foreground, #71717a)); }",
    ".t3e-launcher-more-btn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 0; border-radius: 8px; background: transparent; color: var(--cx-ink-3, var(--muted-foreground, #71717a)); cursor: pointer; transition: background-color 140ms ease, color 140ms ease; }",
    ".t3e-launcher-more-btn:hover { background: var(--cx-hover, var(--accent, rgba(127, 127, 127, 0.1))); color: var(--cx-ink-1, var(--foreground, #0d0d0d)); }",
    ".t3e-launcher-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }",
    "@container (max-width: 520px) { .t3e-launcher-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }",
    "@container (max-width: 350px) { .t3e-launcher-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }",
    ".t3e-launcher-card-wrap { position: relative; min-width: 0; }",
    ".t3e-launcher-card { display: flex; flex-direction: column; justify-content: space-between; align-items: flex-start; width: 100%; height: 88px; padding: 20px 14px 20px 22px; border: 1px solid transparent; border-radius: 16px; background: var(--cx-bubble, var(--muted, #f4f4f5)); color: var(--cx-ink-1, var(--foreground, #0d0d0d)); text-align: left; cursor: pointer; transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease; }",
    ".t3e-launcher-card:hover:not(:disabled), .t3e-launcher-card.is-active:not(:disabled) { background: var(--cx-selected, var(--accent, rgba(127, 127, 127, 0.16))); border-color: var(--cx-line, var(--border, rgba(127, 127, 127, 0.22))); transform: translateY(-1px); }",
    ".t3e-launcher-card:active:not(:disabled) { transform: translateY(0); }",
    ".t3e-launcher-card:focus-visible { outline: none; border-color: var(--cx-accent, var(--primary, #2563eb)); box-shadow: 0 0 0 2px var(--cx-accent-soft, color-mix(in srgb, var(--primary, #2563eb) 14%, transparent)); }",
    ".t3e-launcher-card.is-disabled { opacity: 0.45; cursor: not-allowed; }",
    ".t3e-launcher-card-top { display: flex; width: 100%; align-items: center; justify-content: space-between; gap: 6px; }",
    ".t3e-launcher-card-icon { display: inline-flex; align-items: center; justify-content: center; color: var(--cx-ink-2, var(--muted-foreground, #52525b)); }",
    ".t3e-launcher-card-icon svg { width: 16px !important; height: 16px !important; }",
    ".t3e-launcher-card-kbd { font-size: 11px; font-weight: 500; line-height: 16px; color: var(--cx-ink-4, var(--muted-foreground, #a1a1aa)); opacity: 0; transition: opacity 140ms ease, color 140ms ease; }",
    ".t3e-launcher-card:hover .t3e-launcher-card-kbd, .t3e-launcher-card.is-active .t3e-launcher-card-kbd, .t3e-launcher-grid:focus-within .t3e-launcher-card-kbd { opacity: 1; color: var(--cx-ink-2, var(--muted-foreground, #52525b)); }",
    ".t3e-launcher-card-label { width: 100%; font-size: 13px; font-weight: 400; line-height: 20px; color: var(--cx-ink-2, var(--muted-foreground, #52525b)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
    ".t3e-launcher-profile-btn { position: absolute; top: 10px; right: 28px; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 0; border-radius: 6px; background: transparent; color: var(--cx-ink-3, var(--muted-foreground, #71717a)); cursor: pointer; transition: background-color 140ms ease, color 140ms ease; }",
    ".t3e-launcher-profile-btn:hover { background: var(--cx-hover, var(--accent, rgba(127, 127, 127, 0.1))); color: var(--cx-ink-1, var(--foreground, #0d0d0d)); }",
    ".t3e-launcher-empty { padding: 20px 8px; text-align: center; font-size: 13px; color: var(--cx-ink-3, var(--muted-foreground, #71717a)); }",
  ].join("\n");
  document.head.prepend(st);
}

export function createTabBarRuntime(host) {
  const {
    React,
    jsx,
    jsxs,
    useI18n,
    useFormatMessage,
    cn,
    Button,
    PlusIcon,
    Menu,
    MenuTrigger,
    MenuPopup,
    MenuItem,
    ChevronDown,
    tabModifiers = [],
    matchShortcut,
    renderItemIcon,
    DisabledTooltip,
    isEditableTarget,
    popupSelector,
  } = host;

  function T3NewTabStripControl({ btnRef, newTabOpen, selected, addLabel, onOpenNewTab, onCloseNewTab }) {
    t3EnsureTabBarStyles();
    const isZh = t3WpIsZh();
    if (!newTabOpen) {
      return jsx(Button, {
        ref: btnRef,
        type: "button",
        "aria-label": addLabel,
        className: "t3e-new-tab-add shrink-0",
        size: "icon-xs",
        variant: "ghost-muted",
        onClick: onOpenNewTab,
        children: jsx(PlusIcon, { className: "size-3.5" })
      });
    }
    const title = isZh ? "新标签页" : "New tab";
    const closeTitle = isZh ? "关闭标签页" : "Close tab";
    return jsxs("div", {
      "data-active-tab": selected ? "true" : "false",
      "data-t3e-new-tab": "true",
      className: "t3e-new-tab-pill",
      children: [
        jsx("button", {
          type: "button",
          className: "t3e-new-tab-close",
          title: closeTitle,
          "aria-label": closeTitle,
          onClick: (ev) => { ev.stopPropagation(); onCloseNewTab(); },
          children: jsxs("svg", {
            "aria-hidden": true, viewBox: "0 0 16 16", width: 12, height: 12, fill: "none",
            stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round",
            children: [
              jsx("path", { d: "M4.5 4.5 11.5 11.5" }, "a"),
              jsx("path", { d: "M11.5 4.5 4.5 11.5" }, "b")
            ]
          })
        }),
        jsx("button", {
          ref: btnRef,
          type: "button",
          className: "t3e-new-tab-main",
          title,
          onClick: onOpenNewTab,
          children: jsx("span", { className: "truncate", children: title })
        })
      ]
    });
  }

  function T3ChatGptSurfaceLauncher(props) {
    t3EnsureTabBarStyles();
    const i18n = typeof useI18n === "function" ? useI18n() : (s) => s;
    const formatMessage = typeof useFormatMessage === "function" ? useFormatMessage() : (s) => s;
    const isZh = t3WpIsZh();
    const safeLabel = (key, zhText) => {
      let out = "";
      try { out = i18n(key); } catch {}
      if (typeof out === "string" && out.trim() && (!isZh || out !== key)) return out;
      return isZh ? zhText : key;
    };
    const [query, setQuery] = React.useState("");
    const [showAll, setShowAll] = React.useState(false);
    const [activeIdx, setActiveIdx] = React.useState(-1);
    const [addressError, setAddressError] = React.useState(false);
    const inputRef = React.useRef(null);
    const rootRef = React.useRef(null);
    const opening = React.useRef(false);

    const wrapPick = (fn) => fn ? (...args) => { props.onDismiss?.(); fn(...args); } : undefined;

    const items = (props.items || []).map((item) => ({
      ...item,
      id: item.id || LAUNCHER_IDS[item.shortcut] ||
        (typeof item.label === "string" ? item.label.toLowerCase().replace(/\s+/g, "-") : String(item.shortcut || "item")),
      onClick: wrapPick(item.onClick),
    }));
    const rank = (item) => {
      const index = LAUNCHER_ORDER.indexOf(item.id);
      return index < 0 ? LAUNCHER_ORDER.length : index;
    };
    const allItems = items.sort((a, b) => rank(a) - rank(b));

    const selectable = allItems.filter((item) => item.available);
    const unavailableCount = allItems.length - selectable.length;
    const visibleItems = showAll ? allItems : selectable;
    const clampedIdx = selectable.length === 0 ? -1 : Math.min(activeIdx, selectable.length - 1);

    const onShortcutKey = (React.useEffectEvent || ((fn) => fn))((ev) => {
      if (ev.defaultPrevented || ev.repeat || ev.isComposing) return;
      const target = typeof matchShortcut === "function" ? matchShortcut(selectable, ev) : null;
      if (!target || !rootRef.current || rootRef.current.getClientRects().length === 0 || document.querySelector(popupSelector)) return;
      const el = ev.composedPath()[0] ?? ev.target;
      if (el instanceof Element && typeof isEditableTarget === "function" && isEditableTarget(el)) return;
      ev.preventDefault();
      ev.stopPropagation();
      target.onClick?.();
    });

    React.useEffect(() => {
      const handler = (ev) => onShortcutKey(ev);
      window.addEventListener("keydown", handler, true);
      return () => window.removeEventListener("keydown", handler, true);
    }, []);

    const handleSubmit = async (ev) => {
      ev.preventDefault();
      const raw = query.trim();
      if (!raw || !props.browserAvailable || !props.onAddBrowser || opening.current) return;
      opening.current = true;
      setAddressError(false);
      try {
        if (await props.onAddBrowser(raw)) props.onDismiss?.();
        else setAddressError(true);
      } catch {
        setAddressError(true);
      } finally {
        opening.current = false;
      }
    };

    const handleKeyDown = (ev) => {
      if (ev.defaultPrevented || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (ev.key === "Escape") {
        if (ev.target instanceof Element && typeof isEditableTarget === "function" && isEditableTarget(ev.target) && query) {
          ev.preventDefault();
          setQuery("");
          setAddressError(false);
        } else {
          ev.preventDefault();
          props.onDismiss?.();
        }
        return;
      }
      if (ev.target instanceof Element && typeof isEditableTarget === "function" && isEditableTarget(ev.target)) return;
      if (selectable.length === 0) return;
      if (ev.key === "ArrowDown" || ev.key === "ArrowRight") {
        ev.preventDefault();
        setActiveIdx((clampedIdx + 1) % selectable.length);
      } else if (ev.key === "ArrowUp" || ev.key === "ArrowLeft") {
        ev.preventDefault();
        setActiveIdx(clampedIdx === -1 ? selectable.length - 1 : (clampedIdx - 1 + selectable.length) % selectable.length);
      } else if (ev.key === "Enter" && clampedIdx >= 0 && selectable[clampedIdx]) {
        ev.preventDefault();
        selectable[clampedIdx].onClick?.();
      }
    };

    const shortcutKeys = selectable.map((item) => item.shortcut || "").join("");
    const browserProfiles = props.browserProfiles || [];
    const showBrowserProfiles = props.browserAvailable && browserProfiles.length > 1;
    const hasMoreMenu = unavailableCount > 0 || showBrowserProfiles;
    const renderProfiles = (renderLabel, keyPrefix = "") => browserProfiles.map((profile) =>
      jsx(MenuItem, {
        onClick: wrapPick(() => props.onAddBrowserInProfile?.(profile.id)),
        children: renderLabel(profile.name)
      }, keyPrefix + profile.id)
    );

    return jsx("div", {
      ref: rootRef,
      "data-workspace-focus-default": true,
      tabIndex: 0,
      onKeyDown: handleKeyDown,
      "aria-label": safeLabel("Open a surface", "打开工作区面板"),
      "data-surface-launcher-keys": shortcutKeys,
      className: "t3e-launcher-root scrollbar-gutter-both",
      children: jsxs("div", {
        className: "t3e-launcher-inner",
        children: [
          jsxs("form", {
            className: "t3e-launcher-search",
            onSubmit: handleSubmit,
            children: [
              jsxs("svg", {
                "aria-hidden": true, viewBox: "0 0 24 24", width: 16, height: 16, fill: "none",
                stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round",
                className: "t3e-launcher-search-icon",
                children: [
                  jsx("circle", { cx: 11, cy: 11, r: 7 }, "c"),
                  jsx("path", { d: "m20 20-3.5-3.5" }, "p")
                ]
              }),
              jsx("input", {
                ref: inputRef,
                type: "text",
                value: query,
                onChange: (ev) => { setQuery(ev.target.value); setAddressError(false); },
                placeholder: isZh ? "搜索网页或输入网址" : "Search the web or enter a URL",
                "aria-label": isZh ? "浏览器地址栏" : "Browser address bar",
                disabled: !props.browserAvailable,
                enterKeyHint: "go",
                className: "t3e-launcher-input",
                spellCheck: false
              }),
              query ? jsx("button", {
                type: "button",
                className: "t3e-launcher-clear",
                "aria-label": isZh ? "清除" : "Clear",
                onClick: () => { setQuery(""); setAddressError(false); inputRef.current?.focus(); },
                children: "×"
              }) : null
            ]
          }),
          addressError ? jsx("p", {
            className: "mb-2 text-xs text-muted-foreground",
            role: "status",
            children: isZh ? "无法打开此地址或搜索结果，请检查输入后重试。" : "Could not open this address or search. Check the input and try again."
          }) : null,
          jsxs("div", {
            className: "t3e-launcher-section",
            children: [
              jsxs("div", {
                className: "t3e-launcher-sec-hdr",
                children: [
                  jsx("span", { className: "t3e-launcher-sec-title", children: isZh ? "打开" : "Open" }),
                  hasMoreMenu ? jsxs(Menu, {
                    children: [
                      jsx(MenuTrigger, {
                        render: jsx("button", {
                          type: "button",
                          className: "t3e-launcher-more-btn",
                          "aria-label": isZh ? "更多选项" : "More options"
                        }),
                        children: jsxs("svg", {
                          "aria-hidden": true, viewBox: "0 0 24 24", width: 16, height: 16, fill: "currentColor",
                          children: [
                            jsx("circle", { cx: 6, cy: 12, r: 1.5 }, "1"),
                            jsx("circle", { cx: 12, cy: 12, r: 1.5 }, "2"),
                            jsx("circle", { cx: 18, cy: 12, r: 1.5 }, "3")
                          ]
                        })
                      }),
                      jsxs(MenuPopup, {
                        align: "end", side: "bottom", sideOffset: 6, className: "min-w-44",
                        children: [
                          unavailableCount > 0 ? jsx(MenuItem, {
                            onClick: () => setShowAll((v) => !v),
                            children: isZh ? (showAll ? "隐藏不可用面板" : "显示全部面板 (" + unavailableCount + " 项不可用)") : (showAll ? "Hide unavailable panels" : "Show all panels")
                          }) : null,
                          ...(showBrowserProfiles
                            ? renderProfiles((name) => (isZh ? "浏览器 · " : "Browser · ") + name, "prof:")
                            : [])
                        ]
                      })
                    ]
                  }) : null
                ]
              }),
              visibleItems.length > 0
                ? jsxs("div", {
                    className: "t3e-launcher-grid",
                    children: visibleItems.map((item) => {
                      const isActive = clampedIdx !== -1 && selectable[clampedIdx] === item;
                      const cardInner = jsxs("button", {
                        type: "button",
                        disabled: !item.available,
                        onClick: item.available ? item.onClick : undefined,
                        onMouseEnter: () => item.available && setActiveIdx(selectable.indexOf(item)),
                        onMouseLeave: () => setActiveIdx((old) => old === selectable.indexOf(item) ? -1 : old),
                        className: typeof cn === "function" ? cn("t3e-launcher-card", isActive && "is-active", !item.available && "is-disabled") : `t3e-launcher-card ${isActive ? "is-active" : ""} ${!item.available ? "is-disabled" : ""}`.trim(),
                        children: [
                          jsxs("div", {
                            className: "t3e-launcher-card-top",
                            children: [
                              jsx("span", { className: "t3e-launcher-card-icon", children: typeof renderItemIcon === "function" ? renderItemIcon(item, "size-4") : (item.icon ? jsx(item.icon, { className: "size-4" }) : null) }),
                              jsx("span", { className: "t3e-launcher-card-kbd", children: item.shortcut })
                            ]
                          }),
                          jsx("span", { className: "t3e-launcher-card-label", children: formatMessage(item.label) })
                        ]
                      });
                      if (!item.available && item.disabledReason && typeof DisabledTooltip === "function") {
                        return jsx(DisabledTooltip, { reason: item.disabledReason, trigger: cardInner }, item.id);
                      }
                      if (item.id === "browser" && item.available && browserProfiles.length > 1) {
                        return jsxs("div", {
                          className: "t3e-launcher-card-wrap",
                          children: [
                            cardInner,
                            jsxs(Menu, {
                              children: [
                                jsx(MenuTrigger, {
                                  render: jsx("button", {
                                    type: "button",
                                    className: "t3e-launcher-profile-btn",
                                    "aria-label": safeLabel("Open browser in a profile", "在配置文件中打开浏览器"),
                                    onClick: (ev) => ev.stopPropagation()
                                  }),
                                  children: jsx(ChevronDown, { className: "size-3" })
                                }),
                                jsx(MenuPopup, {
                                  align: "end", side: "bottom", sideOffset: 6, className: "max-w-56",
                                  children: renderProfiles((name) => jsx("span", { className: "min-w-0 truncate", children: name }))
                                })
                              ]
                            })
                          ]
                        }, item.id);
                      }
                      return jsx("div", { className: "t3e-launcher-card-wrap", children: cardInner }, item.id);
                    })
                  })
                : jsx("div", {
                    className: "t3e-launcher-empty",
                    children: isZh ? "未找到匹配的面板，按回车打开文件或浏览器" : "No matching panels — press Enter to open Files or Browser"
                  })
            ]
          })
        ]
      })
    });
  }

  function T3ClampTabBeforeAdd({ transform, draggingNodeRect, active }) {
    if (!draggingNodeRect || typeof document === "undefined") return transform;
    const tabEl = active?.data?.current?.sortable?.node?.current
      || document.querySelector('[data-right-panel-tab-list] [data-active-tab]');
    const rowEl = tabEl?.parentElement;
    if (!rowEl) return transform;
    const tabs = rowEl.querySelectorAll(':scope > [data-active-tab]');
    if (!tabs.length) return transform;
    const addEl = tabs[tabs.length - 1].nextElementSibling;
    const rowRect = rowEl.getBoundingClientRect();
    const minLeft = rowRect.left;
    const maxRight = addEl ? addEl.getBoundingClientRect().left - 4 : rowRect.right;
    const minX = minLeft - draggingNodeRect.left;
    const maxX = Math.max(minX, maxRight - draggingNodeRect.right);
    return {
      ...transform,
      x: Math.min(Math.max(transform.x, minX), maxX),
      y: 0
    };
  }

  const T3TabModifiers = Array.isArray(tabModifiers) ? [...tabModifiers, T3ClampTabBeforeAdd] : [T3ClampTabBeforeAdd];

  function T3TrackTabDrag(props) {
    const drag = React.useRef(null);
    React.useEffect(() => () => drag.current?.cancel(), []);
    return React.useMemo(() => ({
      start(event) {
        drag.current?.cancel();
        const pointer = event.activatorEvent;
        const bar = pointer?.target?.closest?.('[data-right-panel-tabbar]');
        if (!props.enhancerFloatTab || !bar || typeof pointer.clientY !== "number") return;
        const tab = pointer.target.closest('[data-active-tab]');
        const zone = (tab ?? bar).getBoundingClientRect();
        const tabTitle = (tab?.textContent || "").trim() || "Window";
        const isZh = t3WpIsZh();
        const record = { zone, startY: pointer.clientY, point: { x: pointer.clientX, y: pointer.clientY }, ghost: null };
        const ensureGhost = () => {
          if (record.ghost || typeof document === "undefined" || !document.body) return record.ghost;
          const el = document.createElement("div");
          el.className = "t3e-detach-ghost";
          const hdr = document.createElement("div");
          hdr.className = "t3e-detach-ghost-hdr";
          hdr.textContent = tabTitle;
          const body = document.createElement("div");
          body.className = "t3e-detach-ghost-body";
          body.textContent = isZh ? "松开以独立窗口打开" : "Release to float window";
          el.appendChild(hdr);
          el.appendChild(body);
          document.body.appendChild(el);
          record.ghost = el;
          return el;
        };
        const removeGhost = () => {
          if (record.ghost) {
            record.ghost.remove();
            record.ghost = null;
          }
        };
        const track = (event) => {
          if (event.pointerId !== pointer.pointerId) return;
          record.point = { x: event.clientX, y: event.clientY };
          const outside = tabDroppedOutside(zone, record.startY, event.clientY);
          bar.toggleAttribute("data-t3e-detach-ready", outside);
          if (outside) {
            const ghost = ensureGhost();
            if (ghost) ghost.style.transform = "translate3d(" + Math.round(event.clientX - 118) + "px," + Math.round(event.clientY - 16) + "px,0)";
          } else {
            removeGhost();
          }
        };
        record.cancel = () => {
          window.removeEventListener("pointermove", track, true);
          window.removeEventListener("pointerup", track, true);
          window.removeEventListener("pointercancel", record.cancel, true);
          window.removeEventListener("blur", record.cancel, true);
          bar.removeAttribute("data-t3e-detach-ready");
          removeGhost();
          drag.current = null;
        };
        window.addEventListener("pointermove", track, true);
        window.addEventListener("pointerup", track, true);
        window.addEventListener("pointercancel", record.cancel, true);
        window.addEventListener("blur", record.cancel, true);
        drag.current = record;
      },
      cancel() { drag.current?.cancel(); },
      finish(event) {
        const record = drag.current;
        if (!record) return false;
        record.cancel();
        const surface = props.surfaces.find((item) => item.id === event.active.id);
        if (!surface || !tabDroppedOutside(record.zone, record.startY, record.point.y)) return false;
        props.enhancerFloatTab(surface, record.point);
        return true;
      }
    }), [props.enhancerFloatTab, props.surfaces]);
  }

  return {
    T3NewTabStripControl,
    T3ChatGptSurfaceLauncher,
    T3ClampTabBeforeAdd,
    T3TabModifiers,
    T3TrackTabDrag,
  };
}
