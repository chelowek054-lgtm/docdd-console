import { defineEventHandler, getRouterParam } from 'h3';

import { mapV2Files } from '../../../../lib/maps-v2';
import { readManifest } from '../../../../lib/workspace';
import { fail } from '../../../../utils/http';
import { mapsV2Access } from '../../../../utils/maps-v2-access';
import { findProject } from '../../../../utils/projects';

export default defineEventHandler(async (event) => {
  const project = await findProject(getRouterParam(event, 'id') ?? '');
  if (!project) return fail(event, 404, 'project_not_found', 'Проект не найден');
  const access = mapsV2Access(event, project.root);
  if (!access.senior || access.agent) return fail(event, 403, 'forbidden', 'Нет права управлять картами');
  const files = mapV2Files(project.root);
  const users = (readManifest(project.root).team ?? []).map(member => member.login);
  return {
    users, grants: files.grants(),
    maps: files.list().map(({ id, title, deletedAt, actor, revision }) => ({ id, title, deletedAt, actor, revision }))
  };
});
