import { msg } from "gt-react";
import type { Icon } from "../components/Icons";

const OnesIcon: Icon = (props) => (
  <svg {...props} viewBox="0 0 24 24" fill="none">
    <path
      fill="currentColor"
      d="M12 2a10 10 0 1 1 0 20a10 10 0 0 1 0-20ZM12 5.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13ZM12 9a3 3 0 1 1 0 6a3 3 0 0 1 0-6Z"
    />
  </svg>
);

export const issueTrackerPresentations = {
  ones: { providerName: "ONES", Icon: OnesIcon },
};

export const onesProjectBindingDescription = msg(
  "Select the ONES projects whose issues should appear for each local project. Existing team bindings still show issues across the team.",
);
export const onesTeamScopeLabel = (team: string) => msg`${{ team: team }} (entire team)`;

export const onesLegacyServer = msg(
  "This environment only supports ONES teams. Update its server to select projects.",
);
export const onesProjectsEmpty = msg(
  "ONES returned no projects. Check project access and refresh.",
);
