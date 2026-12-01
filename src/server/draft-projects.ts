import type { AiOptions } from './ai-runs.ts';

type DraftProjects = NonNullable<AiOptions['draftHost']>['projects'];

export function parseDraftProjects(json: string): DraftProjects {
  const projects = JSON.parse(json) as DraftProjects;
  if (!projects || Array.isArray(projects) || typeof projects !== 'object' || !Object.keys(projects).length ||
      !Object.values(projects).every(validDraftProject)) {
    throw new Error('Each isolated Paseo project needs an absolute checkout path on the draft host.');
  }
  return projects;
}

function validDraftProject(project: DraftProjects[string]): boolean {
  return Boolean(project) && typeof project.repository === 'string' &&
    /^(?:\/|[a-z]:[/\\])/i.test(project.repository) &&
    (project.projectId === undefined || typeof project.projectId === 'string');
}
