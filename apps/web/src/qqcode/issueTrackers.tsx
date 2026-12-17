import type { Icon } from "../components/Icons";

export const OnesIcon: Icon = (props) => (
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
