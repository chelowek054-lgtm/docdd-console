import { defineEventHandler, getQuery, getRouterParam } from 'h3';

import { lintMapV2, MAP_V2_TEMPLATES, mapV2Files, mapV2TemplateRules, readMapV2Slice } from '../../../../lib/maps-v2';
import { fail } from '../../../../utils/http';
import { mapsV2Access } from '../../../../utils/maps-v2-access';
import { findProject } from '../../../../utils/projects';

export default defineEventHandler(async (event) => {
  const project = await findProject(getRouterParam(event, 'id') ?? '');
  if (!project) return fail(event, 404, 'project_not_found', 'Проект не найден');

  const id = getRouterParam(event, 'mapId') ?? '';
  if (!mapsV2Access(event, project.root).allows(id, 'read')) {
    return fail(event, 403, 'map_read_forbidden', 'Нет права чтения карты');
  }
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) return fail(event, 400, 'invalid_map_id', 'Недопустимый ID карты');
  const query = getQuery(event);
  if (query.group !== undefined && (typeof query.group !== 'string' || !query.group)) {
    return fail(event, 400, 'invalid_group', 'Нужен ID группы');
  }
  const saved = mapV2Files(project.root).read(id);
  if (!saved || saved.deletedAt) return fail(event, 404, 'map_not_found', 'Карта не найдена');
  const { graph, ...map } = saved;
  if (query.view === 'full') return { map, graph };
  const slice = readMapV2Slice(graph, query.group);
  if (!slice) return fail(event, 404, 'group_not_found', 'Группа не найдена');
  return { map, slice, findings: lintMapV2(graph, map.template ? mapV2TemplateRules(map.template) : MAP_V2_TEMPLATES[map.kind], 'update', map.childLimit) };
});
