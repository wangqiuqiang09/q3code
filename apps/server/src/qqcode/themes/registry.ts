import * as Schema from "effect/Schema";
import { EnvironmentThemeFile, type EnvironmentTheme } from "@t3tools/contracts";

import chatgptAppTheme from "./chatgpt-app.json" with { type: "json" };

export const builtInEnvironmentThemes: ReadonlyArray<EnvironmentTheme> = [
  { id: "chatgpt-app", ...Schema.decodeUnknownSync(EnvironmentThemeFile)(chatgptAppTheme) },
];
