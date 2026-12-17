"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");

const { digest, readEntryBuffer, getAsarAppVersion, validateScriptSyntax, writePatchedAsar } = require("./asar.cjs");
const { parseImports, parseExports } = require("./js-ast.cjs");
const { findPatchTarget, createPatchContext, verifyInjectedScope } = require("./resolver.cjs");
const { ENHANCER_VERSION } = require("./version.cjs");
const timelineCollapse = require("./patches/timeline-collapse.cjs");
const usageRings = require("./patches/usage-rings.cjs");
const sidebarNewChat = require("./patches/sidebar-new-chat.cjs");
const newChatLayout = require("./patches/new-chat-layout.cjs");
const inlineFileDiff = require("./patches/inline-file-diff.cjs");
const filesChangesExplorer = require("./patches/files-changes-explorer.cjs");
const workspaceFloatingPanels = require("./patches/workspace-floating-panels.cjs");
const noTelemetry = require("./patches/no-telemetry.cjs");
const desktopTray = require("./patches/desktop-tray.cjs");

const ALL_PATCHES = [
  noTelemetry, noTelemetry.relayPatch, noTelemetry.clientPatch, noTelemetry.uiPatch,
  noTelemetry.desktopPatch,
  timelineCollapse, timelineCollapse.summaryPatch, inlineFileDiff, inlineFileDiff.sideRevealPatch, usageRings, sidebarNewChat, newChatLayout, filesChangesExplorer,
  workspaceFloatingPanels, workspaceFloatingPanels.tabBarPatch, workspaceFloatingPanels.previewToolbarPatch,
  workspaceFloatingPanels.responsivePreviewPatch, workspaceFloatingPanels.miniPlayerPatch,
  workspaceFloatingPanels.previewSurfacePatch, workspaceFloatingPanels.previewStorePatch, desktopTray,
];

const BUILD_META_KEY = "t3e-build-meta.json";

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function markerBoundaryRegex(marker) {
  return new RegExp(`(?:^|[^A-Za-z0-9_])${escapeRegExp(marker)}(?:$|[^A-Za-z0-9_])`);
}

function hasExactMarker(text, marker) {
  return Boolean(marker && markerBoundaryRegex(marker).test(text));
}

const allMarkerAlternation = ALL_PATCHES.flatMap(({ marker, legacyMarkers }) =>
  [marker, ...(legacyMarkers ?? [])]
).filter(Boolean).map(escapeRegExp).join("|");
const enhancementMarkers = new RegExp(`(?:^|[^A-Za-z0-9_])(?:${allMarkerAlternation})(?:$|[^A-Za-z0-9_])`);
const archiveEnhancementCache = new WeakMap();

function isDesktopPatch(patch) {
  return patch.scope === "desktop" || Boolean(patch.targetRegex && patch.targetRegex.test("apps/desktop/dist-electron/main.cjs"));
}

function applicablePatchesForArchive(asar, patches = ALL_PATCHES) {
  const hasServer = asar.entries.some(({ key }) => key.startsWith("apps/server/"));
  const hasDesktop = asar.entries.some(({ key }) => key === "apps/desktop/dist-electron/main.cjs");
  return patches.filter((patch) => (isDesktopPatch(patch) ? hasDesktop : hasServer));
}

function isKnownOriginalHash(patch, hash) {
  if (patch.originalHash && hash === patch.originalHash) return true;
  if (Array.isArray(patch.knownHashes) && patch.knownHashes.includes(hash)) return true;
  return false;
}

function hasAnyPatchMarker(text, patches) {
  for (const p of patches) {
    if (p.marker && hasExactMarker(text, p.marker)) return true;
    if (Array.isArray(p.legacyMarkers) && p.legacyMarkers.some((m) => hasExactMarker(text, m))) return true;
  }
  return false;
}

function hasArchiveEnhancements(asar) {
  if (!archiveEnhancementCache.has(asar)) {
    archiveEnhancementCache.set(asar, asar.entries.some((entry) =>
      /\.[cm]?js$/.test(entry.key) && enhancementMarkers.test(readEntryBuffer(asar, entry).toString("utf8"))
    ));
  }
  return archiveEnhancementCache.get(asar);
}

// Keep every marker for a shared host file visible to partial install plans.
function locatePatches(asar, patches) {
  const targets = new Map();
  const knownPatches = [...new Set([...ALL_PATCHES, ...patches])];
  return patches.map((patch) => {
    const spec = patch.targetSpec ?? patch.targetRegex;
    if (!targets.has(spec)) {
      const related = knownPatches.filter((item) => (item.targetSpec ?? item.targetRegex) === spec);
      const entry = findPatchTarget(asar, patch, related);
      const text = entry.content.toString("utf8");
      targets.set(spec, { entry, text, modified: enhancementMarkers.test(text) || hasAnyPatchMarker(text, patches) });
    }
    return { patch, ...targets.get(spec) };
  });
}

function runPatchStep(asar, entry, source, patch, enabledIds) {
  const hostSource = source.replace(/\r?\n?\/\/# sourceMappingURL=[^\r\n]*\s*$/, "");
  const ctx = createPatchContext(asar, entry, hostSource, enabledIds);
  const patched = patch.apply(hostSource, ctx);
  const nextStr = ctx.getInjectedImports().join("") + patched;
  assert(hasExactMarker(nextStr, patch.marker), `Patch ${patch.id} did not emit marker ${patch.marker}`);
  const snippets = ctx.getInjectedCodeSnippets();
  if (snippets.length > 0) {
    verifyInjectedScope(nextStr, snippets, `${patch.id} (${entry.key})`, patch.allowedGlobals || []);
  }
  return { text: nextStr, additions: ctx.getAdditions() };
}

function serializeBuildPlan(plan, selectedPatches) {
  if (!plan) return undefined;
  return {
    presetId: plan.presetId || null,
    packIds: Array.isArray(plan.packIds) ? [...plan.packIds] : [],
    selectedPatchIds: Array.isArray(plan.selectedPatches)
      ? plan.selectedPatches.map((p) => p.id)
      : selectedPatches.map((p) => p.id),
    excludedPatchIds: Array.isArray(plan.excludedPatchIds) ? [...plan.excludedPatchIds] : [],
    includeTheme: Boolean(plan.includeTheme),
    officialOnly: Boolean(plan.officialOnly),
    patchOnly: Boolean(plan.patchOnly),
    themeOnly: Boolean(plan.themeOnly),
    telemetryDisabled: Boolean(plan.telemetryDisabled),
  };
}

function buildPatchedArchive(baselineAsar, selectedPatches, outputPath, options = {}) {
  assert(!hasArchiveEnhancements(baselineAsar), "构建补丁需要未修改的原版 ASAR");
  const applicable = applicablePatchesForArchive(baselineAsar, selectedPatches);
  const enabledIds = new Set(applicable.map(({ id }) => id));
  const appVersion = getAsarAppVersion(baselineAsar);
  const grouped = new Map();
  for (const { patch, entry, text, modified } of locatePatches(baselineAsar, applicable)) {
    assert(!modified, `补丁 ${patch.id} 需要未修改的原版文件（${entry.key}）`);
    const entryHash = entry.entry.integrity.hash;
    const verifiedHash = isKnownOriginalHash(patch, entryHash);
    if (!verifiedHash) {
      assert(
        patch.targetSpec && patch.crossVersion !== false,
        `基线文件 ${entry.key} 校验和不匹配（补丁 ${patch.id} 仅支持已验证版本）`
      );
    }
    if (!grouped.has(entry.key)) {
      grouped.set(entry.key, { entry, entryHash, text, patches: [] });
    }
    grouped.get(entry.key).patches.push({ patch, compat: verifiedHash ? "verified" : "auto-adapted" });
  }

  const replacements = [];
  const assets = new Map();
  const report = [];
  for (const { entry, entryHash, text, patches } of grouped.values()) {
    let currentStr = text;
    for (const { patch } of patches) {
      const { text: patched, additions } = runPatchStep(baselineAsar, entry, currentStr, patch, enabledIds);
      currentStr = patched;
      for (const asset of additions) {
        const previous = assets.get(asset.key);
        if (previous) assert(previous.content.equals(asset.content), `Conflicting runtime asset: ${asset.key}`);
        else assets.set(asset.key, asset);
      }
    }
    const replacement = Buffer.from(currentStr, "utf8");
    validateScriptSyntax(replacement, entry.key, `${patches.map((p) => p.patch.id).join("+")} (${entry.key})`);
    replacements.push({ key: entry.key, replacement });
    const patchedHash = digest(replacement);
    for (const { patch, compat } of patches) {
      report.push({
        id: patch.id,
        key: entry.key,
        original: entryHash,
        patched: patchedHash,
        compat,
        appVersion,
      });
    }
  }
  for (const { key, content } of assets.values()) validateScriptSyntax(content, key, key);
  const replacementMap = new Map(replacements.map((r) => [r.key, r.replacement.toString("utf8")]));
  const assetExportsCache = new Map();
  const getModuleTextForKey = (targetKey) => {
    const added = assets.get(targetKey);
    if (added) return added.content.toString("utf8");
    if (replacementMap.has(targetKey)) return replacementMap.get(targetKey);
    if (baselineAsar.byKey.has(targetKey)) return readEntryBuffer(baselineAsar, baselineAsar.byKey.get(targetKey)).toString("utf8");
    return null;
  };
  const getExportSetForKey = (targetKey, visiting = new Set()) => {
    if (assetExportsCache.has(targetKey)) return assetExportsCache.get(targetKey);
    if (visiting.has(targetKey)) return new Set();
    const targetText = getModuleTextForKey(targetKey);
    assert(targetText !== null, `Patched module imports missing asset ${targetKey}`);
    const nextVisiting = new Set(visiting);
    nextVisiting.add(targetKey);
    const names = new Set();
    for (const ex of parseExports(targetText)) {
      if (ex.exported === "*" && ex.from && ex.from.startsWith(".")) {
        const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(targetKey), ex.from));
        if (getModuleTextForKey(resolved) !== null) {
          for (const subName of getExportSetForKey(resolved, nextVisiting)) {
            if (subName !== "default") names.add(subName);
          }
        }
        continue;
      }
      if (ex.from && ex.from.startsWith(".")) {
        const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(targetKey), ex.from));
        if (getModuleTextForKey(resolved) !== null && ex.local !== "*") {
          const sourceExports = getExportSetForKey(resolved, nextVisiting);
          assert(
            sourceExports.has(ex.local),
            `Re-export "${ex.local}" as "${ex.exported}" from ${ex.from} in ${targetKey} does not match any export of ${resolved}`
          );
        }
      }
      names.add(ex.exported);
    }
    assetExportsCache.set(targetKey, names);
    return names;
  };
  for (const { key, replacement } of replacements) {
    const srcText = replacement.toString("utf8");
    for (const imp of parseImports(srcText)) {
      if (!imp.specifier.startsWith(".")) continue;
      const resolvedKey = path.posix.normalize(path.posix.join(path.posix.dirname(key), imp.specifier));
      const exportsSet = getExportSetForKey(resolvedKey);
      for (const spec of imp.specifiers) {
        if (spec.imported === "*") continue;
        assert(
          exportsSet.has(spec.imported),
          `Injected/retained import "${spec.imported}" from ${imp.specifier} in ${key} does not match any export of ${resolvedKey}`
        );
      }
    }
  }
  for (const { key, content } of assets.values()) {
    for (const imp of parseImports(content.toString("utf8"))) {
      if (!imp.specifier.startsWith(".")) continue;
      const resolvedKey = path.posix.normalize(path.posix.join(path.posix.dirname(key), imp.specifier));
      const exportsSet = getExportSetForKey(resolvedKey);
      for (const spec of imp.specifiers) {
        if (spec.imported === "*") continue;
        assert(
          exportsSet.has(spec.imported),
          `Injected runtime asset "${key}" import "${spec.imported}" from ${imp.specifier} does not match any export of ${resolvedKey}`
        );
      }
    }
  }
  const additionsToWrite = [...assets.values()];
  if (!baselineAsar.byKey.has(BUILD_META_KEY) && !assets.has(BUILD_META_KEY)) {
    const metaModules = {};
    for (const item of report) metaModules[item.id] = item.compat;
    const compatTier = report.some((item) => item.compat === "auto-adapted") ? "auto-adapted" : "verified";
    const serializedPlan = serializeBuildPlan(options?.plan, selectedPatches);
    additionsToWrite.push({
      key: BUILD_META_KEY,
      content: Buffer.from(JSON.stringify({
        enhancerVersion: ENHANCER_VERSION,
        appVersion,
        compatTier,
        modules: metaModules,
        ...(serializedPlan ? { plan: serializedPlan } : {}),
      }, null, 2) + "\n", "utf8"),
    });
  }
  writePatchedAsar(baselineAsar, replacements, outputPath, additionsToWrite);
  return report;
}

module.exports = {
  ALL_PATCHES,
  applicablePatchesForArchive,
  buildPatchedArchive,
  hasArchiveEnhancements,
};
