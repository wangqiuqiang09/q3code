import * as Effect from "effect/Effect";

import * as OnesApi from "./OnesApi.ts";
import * as OnesIssueTracker from "./OnesIssueTracker.ts";

export const make = OnesIssueTracker.make.pipe(
  Effect.provideServiceEffect(OnesApi.OnesApi, OnesApi.make),
);
