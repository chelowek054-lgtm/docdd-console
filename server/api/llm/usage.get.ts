import { defineEventHandler, getQuery } from 'h3';

import { summarize } from '../../lib/llm-usage';
import { tokenRows } from '../../lib/tokens';
import { can, type TeamMember } from '../../lib/permissions';
import { readManifest } from '../../lib/workspace';
import { fail } from '../../utils/http';
import { findProject } from '../../utils/projects';
import { readUsage } from '../../utils/llm-usage-store';

/** Месячная сводка по моделям и задачам одного проекта. */
export default defineEventHandler(async (event) => {
  const query = getQuery(event);
  const projectId = typeof query.projectId === 'string' ? query.projectId : '';
  const project = projectId ? await findProject(projectId) : undefined;
  if (!project) return fail(event, 404, 'project_not_found', 'Откройте проект для просмотра расхода');
  // Командный доступ проверяется по манифесту запрошенного проекта.
  const user = (event.context as { user?: { login: string; admin: boolean } }).user;
  if (user) {
    let team: TeamMember[] | undefined;
    try { team = readManifest(project.root).team; } catch { team = undefined; }
    if (!user.admin && !can(user, team, 'team').allowed) return fail(event, 403, 'forbidden', 'Расход проекта доступен администратору, руководителю и архитектору');
  }
  const month = typeof query.month === 'string' && /^\d{4}-\d{2}$/.test(query.month) ? query.month : new Date().toISOString().slice(0, 7);
  const usage = readUsage();
  const byTask = tokenRows(usage.filter((record) => record.at.startsWith(month)), { projectIds: [projectId] }).filter((row) => row.taskId);
  const { byUser: _private, ...summary } = summarize(usage, month, projectId);
  return { ...summary, byTask };
});
