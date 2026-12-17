"use strict";

const assert = require("node:assert/strict");

const PRIVACY_PATCHES = ["no-telemetry", "no-telemetry-relay", "no-telemetry-client", "no-telemetry-ui", "no-telemetry-desktop"];
const TIMELINE_PATCHES = ["timeline-collapse", "timeline-collapse-summary"];
const DIFF_PATCHES = ["inline-file-diff", "inline-file-diff-side-reveal"];
const FLOATING_PATCHES = ["workspace-floating-panels", "workspace-floating-tab-bar", "workspace-floating-preview-toolbar", "workspace-floating-preview-responsive", "workspace-floating-mini-player", "workspace-floating-preview-surface", "workspace-floating-preview-store"];
const PATCH_GROUPS = [PRIVACY_PATCHES, TIMELINE_PATCHES, DIFF_PATCHES, FLOATING_PATCHES];

const PACKS = [
  {
    id: "theme",
    name: "ChatGPT 外观主题",
    summary: "ChatGPT / Codex 明暗双模主题、图标物理线宽与排版统一（支持 --official 官方稳定层）",
    patchIds: [],
  },
  {
    id: "privacy",
    name: "隐私与去遥测",
    summary: "屏蔽 PostHog 上报、禁读 .claude.json/.codex/auth.json、切断 Axiom OTLP 追踪",
    patchIds: PRIVACY_PATCHES,
  },
  {
    id: "composer",
    name: "输出框与额度圈",
    summary: "+ 附加菜单、常驻权限、合一模型/思考深度滑块、5h/7d 双层额度圈与上下文统计浮层",
    patchIds: ["usage-rings"],
  },
  {
    id: "chat",
    name: "聊天分级与 Diff 优化",
    summary: "收起上级联动折叠、同文件折叠去重、对话内编辑 Diff 预览与侧栏跳转、文件侧栏三段分层浏览",
    patchIds: [...TIMELINE_PATCHES, ...DIFF_PATCHES, "files-changes-explorer"],
  },
  {
    id: "workspace",
    name: "整体界面与小窗交互",
    summary: "侧栏搜索与新聊天、新建对话吸底布局、工作区小窗模式、左右主侧交换、主对话小窗/胶囊与后台系统托盘",
    patchIds: [
      "sidebar-new-chat",
      "new-chat-layout",
      ...FLOATING_PATCHES,
      "desktop-tray",
    ],
  },
];

const PACK_BY_ID = new Map(PACKS.map((p) => [p.id, p]));

const PRESETS = [
  {
    id: "full",
    name: "完整强化版（推荐）",
    summary: "全部 5 大功能：主题 + 去遥测 + 输入框/额度圈 + 聊天分级/Diff + 整体布局/小窗主侧交换",
    packs: ["theme", "privacy", "composer", "chat", "workspace"],
  },
  {
    id: "chat-lite",
    name: "轻量对话增强版",
    summary: "主题 + 去遥测 + 输入框/额度圈 + 聊天分级/Diff（保留原版整体布局与分栏）",
    packs: ["theme", "privacy", "composer", "chat"],
  },
  {
    id: "clean",
    name: "主题 + 去遥测纯净版",
    summary: "仅 ChatGPT 外观主题 + 彻底去遥测（零前端交互改动）",
    packs: ["theme", "privacy"],
  },
  {
    id: "privacy-only",
    name: "纯去遥测版",
    summary: "100% 保留官方原版界面与外观，仅彻底禁用全部遥测与身份读取",
    packs: ["privacy"],
  },
  {
    id: "theme-only",
    name: "纯主题版",
    summary: "仅安装 ChatGPT App 外观主题（无需关闭 T3 Code）",
    packs: ["theme"],
  },
];

const PRESET_BY_ID = new Map(PRESETS.map((p) => [p.id, p]));

function selectPatchesFromList(allPatches, flags = new Set()) {
  const disabledIds = new Set();
  for (const { id } of allPatches) {
    if (flags.has(`--no-${id}`)) disabledIds.add(id);
  }
  for (const group of PATCH_GROUPS) {
    if (group.some((id) => disabledIds.has(id))) {
      for (const id of group) disabledIds.add(id);
    }
  }
  return allPatches.filter(({ id }) => !disabledIds.has(id));
}

function resolveInstallPlan(allPatches, options = {}) {
  const {
    preset = null,
    packs = null,
    flags = new Set(),
    excludePatchIds = [],
  } = options;

  const themeOnlyFlag = flags.has("--theme-only");
  const patchOnlyFlag = flags.has("--patch-only");
  const officialOnly = flags.has("--official");

  assert(!(themeOnlyFlag && patchOnlyFlag), "--theme-only 与 --patch-only 不能同时使用");
  assert(!(preset && packs), "--preset 与 --packs 不能同时使用");
  assert(!(themeOnlyFlag && packs), "--theme-only 与 --packs 不能同时使用");
  assert(
    !(themeOnlyFlag && preset && preset.trim().toLowerCase() !== "theme-only"),
    "--theme-only 不能与非 theme-only 预设同时使用"
  );
  assert(
    !(patchOnlyFlag && preset && preset.trim().toLowerCase() === "theme-only"),
    "--patch-only 不能与 theme-only 预设同时使用"
  );

  let selectedPackIds;
  let normalizedPresetId = null;
  if (packs) {
    assert(packs.length > 0, "--packs 至少需要指定一个模块：" + PACKS.map((p) => p.id).join(", "));
    selectedPackIds = [];
    for (const raw of packs) {
      const id = raw.trim().toLowerCase();
      assert(PACK_BY_ID.has(id), `未知功能模块 "${raw}"，可选：${PACKS.map((p) => p.id).join(", ")}`);
      if (!selectedPackIds.includes(id)) selectedPackIds.push(id);
    }
  } else if (preset) {
    const p = PRESET_BY_ID.get(preset.trim().toLowerCase());
    assert(p, `未知版本预设 "${preset}"，可选：${PRESETS.map((x) => x.id).join(", ")}`);
    normalizedPresetId = p.id;
    selectedPackIds = [...p.packs];
  } else if (themeOnlyFlag) {
    normalizedPresetId = "theme-only";
    selectedPackIds = ["theme"];
  } else {
    normalizedPresetId = "full";
    selectedPackIds = [...PRESET_BY_ID.get("full").packs];
  }

  let includeTheme = selectedPackIds.includes("theme") && !patchOnlyFlag;
  if (themeOnlyFlag) {
    selectedPackIds = ["theme"];
    includeTheme = true;
  }

  const effectiveFlags = new Set(flags);
  for (const id of excludePatchIds || []) {
    if (id) effectiveFlags.add(`--no-${id}`);
  }
  const packCandidateIds = new Set(selectedPackIds.flatMap((id) => PACK_BY_ID.get(id).patchIds));
  const candidatePatches = allPatches.filter((p) => packCandidateIds.has(p.id));
  const selectedPatches = selectPatchesFromList(candidatePatches, effectiveFlags);
  const selectedSet = new Set(selectedPatches.map((p) => p.id));
  const excludedPatchIds = [...packCandidateIds].filter((id) => !selectedSet.has(id));
  const packIds = patchOnlyFlag ? selectedPackIds.filter((id) => id !== "theme") : selectedPackIds;
  const patchOnly = !includeTheme;
  const themeOnly = includeTheme && selectedPatches.length === 0;
  const telemetryDisabled = selectedPatches.some((p) => p.id === "no-telemetry");
  const layer3PatchIds = new Set(["composer", "chat", "workspace"].flatMap((id) => PACK_BY_ID.get(id).patchIds));
  const needsLayer3Theme = selectedPatches.some((p) => layer3PatchIds.has(p.id));

  assert(includeTheme || selectedPatches.length > 0, "未选择任何主题或前端补丁模块。");

  return {
    presetId: normalizedPresetId ?? "custom",
    packIds,
    includeTheme,
    officialOnly,
    patchOnly,
    themeOnly,
    telemetryDisabled,
    needsLayer3Warning: includeTheme && officialOnly && needsLayer3Theme,
    selectedPatches,
    excludedPatchIds,
  };
}

function excludePatchGroup(patches, patchId) {
  return selectPatchesFromList(patches, new Set([`--no-${patchId}`]));
}

module.exports = { excludePatchGroup, resolveInstallPlan };
