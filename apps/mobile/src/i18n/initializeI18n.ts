import { initializeGT } from "gt-react-native";

import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "./locales";

// Committed catalogs, so forks and offline installs never reach GT's CDN. English is the source.
// Required on demand: Metro runs every statically imported module at startup, and only one
// locale's catalog is ever used.
const CATALOGS: Readonly<Record<string, () => unknown>> = {
  es: () => ({
    ...require("../qqcode/translations/es.json"),
    ...require("./translations/es.json"),
  }),
  zh: () => ({
    ...require("../qqcode/translations/zh.json"),
    ...require("./translations/zh.json"),
  }),
  "pt-BR": () => ({
    ...require("../qqcode/translations/pt-BR.json"),
    ...require("./translations/pt-BR.json"),
  }),
  fr: () => ({
    ...require("../qqcode/translations/fr.json"),
    ...require("./translations/fr.json"),
  }),
  de: () => ({
    ...require("../qqcode/translations/de.json"),
    ...require("./translations/de.json"),
  }),
  ja: () => ({
    ...require("../qqcode/translations/ja.json"),
    ...require("./translations/ja.json"),
  }),
  ko: () => ({
    ...require("../qqcode/translations/ko.json"),
    ...require("./translations/ko.json"),
  }),
  pl: () => ({
    ...require("../qqcode/translations/pl.json"),
    ...require("./translations/pl.json"),
  }),
  ru: () => ({
    ...require("../qqcode/translations/ru.json"),
    ...require("./translations/ru.json"),
  }),
  sv: () => ({
    ...require("../qqcode/translations/sv.json"),
    ...require("./translations/sv.json"),
  }),
};

initializeGT({
  defaultLocale: DEFAULT_LOCALE,
  locales: [...SUPPORTED_LOCALES],
  loadTranslations: async (locale: string) => CATALOGS[locale]?.() ?? {},
});
