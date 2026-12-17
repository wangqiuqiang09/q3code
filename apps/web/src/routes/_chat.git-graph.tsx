import { createFileRoute } from "@tanstack/react-router";

import { GitGraphPage } from "../qqcode/gitGraph/GitGraphPage";
import { gitGraphSearchFromUrl } from "../qqcode/gitGraph/gitGraphSearch";

export const Route = createFileRoute("/_chat/git-graph")({
  validateSearch: gitGraphSearchFromUrl,
  component: GitGraphPage,
});
