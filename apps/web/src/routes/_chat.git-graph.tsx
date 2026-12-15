import { createFileRoute } from "@tanstack/react-router";

import { GitGraphPage } from "../components/gitGraph/GitGraphPage";
import { gitGraphSearchFromUrl } from "../components/gitGraph/gitGraphSearch";

export const Route = createFileRoute("/_chat/git-graph")({
  validateSearch: gitGraphSearchFromUrl,
  component: GitGraphPage,
});
