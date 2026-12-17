const fs = require("node:fs");
const path = require("node:path");

const { readAsar } = require("./t3code-enhancer/lib/asar.cjs");
const {
  ALL_PATCHES,
  applicablePatchesForArchive,
  buildPatchedArchive,
  hasArchiveEnhancements,
} = require("./t3code-enhancer/lib/engine.cjs");
const { excludePatchGroup, resolveInstallPlan } = require("./t3code-enhancer/lib/packs.cjs");
const floatingPanels = require("./t3code-enhancer/lib/patches/workspace-floating-panels.cjs");

function resourcesDirFor(appOutDir, electronPlatformName, productFilename) {
  return electronPlatformName === "darwin"
    ? path.join(appOutDir, `${productFilename}.app`, "Contents", "Resources")
    : path.join(appOutDir, "resources");
}

function resolveEnhancerSelection(env = process.env) {
  if (env.T3CODE_ENHANCER_DISABLE === "true")
    return { disabled: true, presetId: null, patches: [] };
  const rawPacks = env.T3CODE_ENHANCER_PACKS;
  const packs = rawPacks
    ? rawPacks
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean)
    : null;
  const preset = packs ? null : env.T3CODE_ENHANCER_PRESET?.trim() || "full";
  const plan = resolveInstallPlan(ALL_PATCHES, { preset, packs });
  return { disabled: false, presetId: plan.presetId, patches: plan.selectedPatches };
}

function patchArchive(archivePath, selectedPatches, log) {
  const stat = fs.statSync(archivePath);
  if (!stat.isFile()) return { archivePath, patched: false, skipped: "not-file" };
  const baseline = readAsar(archivePath);
  if (hasArchiveEnhancements(baseline)) {
    log(`[enhancer] ${path.basename(archivePath)} already patched`);
    return { archivePath, patched: false, skipped: "already-patched" };
  }
  let patches = applicablePatchesForArchive(baseline, selectedPatches);
  if (
    patches.some(({ id }) => id === floatingPanels.id) &&
    floatingPanels.usesThreadScopedPreview(baseline)
  ) {
    const supported = excludePatchGroup(patches, floatingPanels.id);
    const skipped = patches.filter((patch) => !supported.includes(patch)).map(({ id }) => id);
    log(
      `[enhancer] ${path.basename(archivePath)} uses thread-scoped preview sessions. Skipping ${skipped.join(", ")}.`,
    );
    patches = supported;
  }
  if (patches.length === 0)
    return { archivePath, patched: false, skipped: "no-applicable-patches" };
  const tempPath = `${archivePath}.enhancer-${process.pid}-${Date.now()}.tmp`;
  try {
    const report = buildPatchedArchive(baseline, patches, tempPath);
    fs.chmodSync(tempPath, stat.mode);
    fs.renameSync(tempPath, archivePath);
    log(
      `[enhancer] Patched ${path.basename(archivePath)} with ${report.length} module${report.length === 1 ? "" : "s"}`,
    );
    return { archivePath, patched: true, patches: report.map((entry) => entry.id) };
  } finally {
    if (fs.existsSync(tempPath)) fs.rmSync(tempPath, { force: true });
  }
}

function applyEnhancerToResources(resourcesDir, options = {}) {
  const env = options.env || process.env;
  const log = options.log || console.log;
  const selection = resolveEnhancerSelection(env);
  if (selection.disabled) {
    log("[enhancer] Disabled by T3CODE_ENHANCER_DISABLE");
    return [];
  }
  const results = [];
  for (const name of ["server.asar", "app.asar"]) {
    const archivePath = path.join(resourcesDir, name);
    if (!fs.existsSync(archivePath)) continue;
    results.push(patchArchive(archivePath, selection.patches, log));
  }
  return results;
}

module.exports = {
  resourcesDirFor,
  resolveEnhancerSelection,
  applyEnhancerToResources,
};
