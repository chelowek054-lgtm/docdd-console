import { defineEventHandler, getRouterParam } from 'h3';

import { mapV2Files } from '../../../../lib/maps-v2';
import { fail } from '../../../../utils/http';
import { canReadMapsV2 } from '../../../../utils/maps-v2-access';
import { findProject } from '../../../../utils/projects';

export default defineEventHandler(async (event) => {
  const project = await findProject(getRouterParam(event, 'id') ?? '');
  if (!project) return fail(event, 404, 'project_not_found', 'Проект не найден');
  if (!canReadMapsV2(event)) return fail(event, 403, 'map_read_forbidden', 'Нет права чтения карт');
  const maps = mapV2Files(project.root).list()
    .filter(map => !map.deletedAt)
    .map(({ id, title, kind, templateId, templateVersion, revision }) => ({ id, title, kind, templateId, templateVersion, revision }));
  return { maps };
});
