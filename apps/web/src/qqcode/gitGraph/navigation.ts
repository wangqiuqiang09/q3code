import { msg } from "gt-react";
import { GitBranchIcon } from "lucide-react";

const path = "/git-graph";

export const gitGraphNavigation = {
  path,
  target: { to: path, search: { project: undefined } },
  icon: GitBranchIcon,
  id: "action:git-graph",
  label: msg("Git graph"),
  command: msg("Open git graph"),
  keywords: ["git graph", "git", "graph", "commits", "branches", "history"],
} as const;
