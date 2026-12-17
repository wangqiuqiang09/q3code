const {
  applyEnhancerToResources,
  resourcesDirFor,
} = require("../enhancer/apply-t3code-enhancer.cjs");
const prepareServerCompileCache = require("../../scripts/prepare-server-compile-cache.cjs");

module.exports = async (context) => {
  const { appOutDir, electronPlatformName, packager } = context;
  const productFilename = packager?.appInfo?.productFilename;
  if (appOutDir && productFilename) {
    applyEnhancerToResources(resourcesDirFor(appOutDir, electronPlatformName, productFilename));
  }

  if (electronPlatformName === "linux") {
    const { default: afterLinuxPack } = await import("../../scripts/linux-after-pack.ts");
    await afterLinuxPack(context);
    return;
  }
  await prepareServerCompileCache(context);
};
