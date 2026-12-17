import { msg } from "gt-i18n";

export const issueTrackerLinkMessages = (account: string) => [
  msg`Connected as ${{ account: account }} · no projects linked yet. Link one to an ONES project to list its issues.`,
];
