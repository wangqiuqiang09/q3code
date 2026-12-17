import { initializeGT } from "gt-react";

import { loadOptionalChunk } from "../lib/chunkReloadGuard";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "./locales";

// English is the source text, so it never loads a chunk.
async function loadTranslations(locale: string): Promise<unknown> {
  if (locale === DEFAULT_LOCALE) return {};
  const [stock, extensions] = await Promise.all([
    loadOptionalChunk(() => import(`./translations/${locale}.json`)),
    loadOptionalChunk(() => import(`../qqcode/translations/${locale}.json`)),
  ]);
  return { ...extensions.default, ...stock.default };
}

initializeGT({
  defaultLocale: DEFAULT_LOCALE,
  locales: [...SUPPORTED_LOCALES],
  loadTranslations,
});
