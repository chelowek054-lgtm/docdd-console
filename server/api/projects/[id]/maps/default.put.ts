import { defineEventHandler, getRouterParam, readBody } from 'h3';

import { customDefinitions, engineMaps } from '../../../../lib/custom-maps';
import { availableDefault, saveDefault } from '../../../../lib/default-map';
import { mapV2Files } from '../../../../lib/maps-v2';
import { readManifest } from '../../../../lib/workspace';
import { fail } from '../../../../utils/http';
import { buildProjectMap } from '../../../../utils/map-service';
import { mapsV2Access } from '../../../../utils/maps-v2-access';
import { findProject } from '../../../../utils/projects';

export default defineEventHandler(async event => {
  const project = await findProject(getRouterParam(event, 'id') ?? '');
  if (!project) return fail(event, 404, 'project_not_found', 'Проект не найден');
  const value = (await readBody<{ value?: unknown }>(event))?.value;
  const { root } = project;
  try {
    const manifest = readManifest(root);
    const engines = typeof value === 'string' && value.startsWith('engine:') ? engineMaps(manifest, buildProjectMap(root)) : [];
    const key = availableDefault(value, engines, customDefinitions(manifest).definitions, id =>
      mapsV2Access(event, root).allows(id, 'read') && mapV2Files(root).list().some(map => !map.deletedAt && map.id === id));
    if (value !== null && !key) return fail(event, 400, 'invalid_map', 'Карта недоступна');
    saveDefault(root, key);
    return { defaultMap: key };
  } catch {
    return fail(event, 422, 'manifest_error', 'Не удалось сохранить стартовую карту в project.yaml');
  }
});
