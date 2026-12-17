export interface GitGraphSearch {
  readonly project: string | undefined;
}
export const gitGraphSearchFromUrl = (raw: Record<string, unknown>): GitGraphSearch => ({
  project: typeof raw.project === "string" && raw.project.trim() ? raw.project.trim() : undefined,
});
export const gitGraphProjectKey = (project: {
  readonly environmentId: string;
  readonly id: string;
}) => JSON.stringify([project.environmentId, project.id]);
