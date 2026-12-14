import { defineEventHandler, getQuery, getRouterParam } from 'h3';

import { destinations, lintMapV2, MAP_V2_TEMPLATES, mapV2Files, mapV2TemplateRules, readMapV2Slice } from '../../../../lib/maps-v2';
import { fail } from '../../../../utils/http';
import { mapsV2Access } from '../../../../utils/maps-v2-access';
import { loadIndex } from '../../../../utils/index-service';
import { findProject } from '../../../../utils/projects';

export default defineEventHandler(async (event) => {
  const project = await findProject(getRouterParam(event, 'id') ?? '');
  if (!project) return fail(event, 404, 'project_not_found', 'Проект не найден');

  const id = getRouterParam(event, 'mapId') ?? '';
  const access = mapsV2Access(event, project.root);
  if (!access.allows(id, 'read')) {
    return fail(event, 403, 'map_read_forbidden', 'Нет права чтения карты');
  }
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) return fail(event, 400, 'invalid_map_id', 'Недопустимый ID карты');
  const query = getQuery(event);
  if (query.group !== undefined && (typeof query.group !== 'string' || !query.group)) {
    return fail(event, 400, 'invalid_group', 'Нужен ID группы');
  }
  const files = mapV2Files(project.root);
  const version = query.revision;
  if (version !== undefined && (typeof version !== 'string' || !/^[1-9]\d*$/.test(version))) return fail(event, 400, 'invalid_revision', 'Нужен номер ревизии');
  const saved = files.atRevision(id, version ? Number(version) : undefined);
  if (!saved || saved.deletedAt) return fail(event, 404, 'map_not_found', 'Карта не найдена');
  const { graph, ...map } = saved;
  if (query.view === 'full') return { map, graph };
  const slice = readMapV2Slice(graph, query.group);
  if (!slice) return fail(event, 404, 'group_not_found', 'Группа не найдена');
  const links = destinations(saved, files.links(),
    (key, rev) => access.allows(key, 'read') ? files.atRevision(key, rev) : null,
    key => loadIndex(project.root).records.find(item => item.id === key && item.status === 'approved')?.title);
  return { map, slice, links, canLink: !version && !access.agent && access.allows(id, 'edit'), findings: lintMapV2(graph, map.template ? mapV2TemplateRules(map.template) : MAP_V2_TEMPLATES[map.kind], 'update', map.childLimit) };
});
