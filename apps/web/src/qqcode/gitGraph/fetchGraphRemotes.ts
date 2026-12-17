import { createEnvironmentRpcCommand } from "@t3tools/client-runtime/state/runtime";
import { WS_METHODS } from "@t3tools/contracts";

import { connectionAtomRuntime } from "../../connection/runtime";

export const fetchGraphRemotes = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:vcs:fetch-graph-remotes",
  tag: WS_METHODS.vcsFetchGraphRemotes,
});
