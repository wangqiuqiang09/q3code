// oxlint-disable-next-line effecttsgo/node-builtin-import -- The Vite plugin serves and emits the same in-memory icons.
import * as NodeFS from "node:fs";
import type { Plugin } from "vite-plus";

import { resolveWebIconOverrides } from "../../scripts/lib/brand-assets.ts";

export function qqcodeWebIcons(): Plugin {
  const icons = new Map(
    resolveWebIconOverrides("production", "").map(({ sourceRelativePath, targetRelativePath }) => [
      targetRelativePath,
      NodeFS.readFileSync(new URL(`../../${sourceRelativePath}`, import.meta.url)),
    ]),
  );

  return {
    name: "qqcode:web-icons",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const file = request.url?.split("?", 1)[0] ?? "";
        const icon = icons.get(file);
        if (!icon) return next();

        response.setHeader("Content-Type", file.endsWith(".ico") ? "image/x-icon" : "image/png");
        response.end(icon);
      });
    },
    generateBundle() {
      for (const [url, icon] of icons) {
        this.emitFile({ type: "asset", fileName: url.slice(1), source: icon });
      }
    },
  };
}
