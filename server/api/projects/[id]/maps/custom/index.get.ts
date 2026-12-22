import { defineEventHandler, getRouterParam } from 'h3';

import { customDefinitions, customMapView, engineMaps, type CustomMapView } from '../../../../../lib/custom-maps';
import { availableDefault } from '../../../../../lib/default-map';
import { mapsV2Access } from '../../../../../utils/maps-v2-access';
import { OutsideRootError, normalizeRoot } from '../../../../../lib/paths';
import { WorkspaceError, readWorkspace } from '../../../../../lib/workspace';
import { fail } from '../../../../../utils/http';
import { buildProjectMap } from '../../../../../utils/map-service';
import { fingerprintProject, memoByFingerprint } from '../../../../../utils/memo';
import { findProject } from '../../../../../utils/projects';

/**
 * Пользовательские карты (docs/adr/0028-custom-maps.md): годные определения из
 * манифеста, беды неверных и вид каждой карты из той же сложенной картины, что
 * отдаёт `GET …/map`, — второй свёртки записей нет, расходиться не с чем.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? '';
  const project = await findProject(id);
  if (!project) {
    return fail(event, 404, 'project_not_found', `Проект \`${id}\` не найден в списке`);
  }

  try {
    const root = normalizeRoot(project.root);
    const manifest = readWorkspace(root).manifest;
    const { definitions, problems } = customDefinitions(manifest);
    const projectMap = memoByFingerprint(project.root, 'map', () => fingerprintProject(project.root), () => buildProjectMap(project.root));
    const maps: Record<string, CustomMapView> = {};
    for (const def of definitions) maps[def.id] = customMapView(projectMap, def);
    // Рабочие карты с движком (ADR-0035): объявленные и уже живущие записями.
    // Кто завёл каждую строку (ADR-0036): экран показывает «Удалить карту» создателю и администратору.
    const owners: Record<string, string | null> = {};
    for (const item of Array.isArray(manifest.maps?.custom) ? manifest.maps.custom : []) {
      const entry = item as { id?: unknown; by?: unknown } | null;
      if (typeof entry?.id === 'string') owners[entry.id] = typeof entry.by === 'string' ? entry.by : null;
    }
    const engines = engineMaps(manifest, projectMap);
    const defaultMap = availableDefault(manifest.default_map, engines, definitions,
      key => mapsV2Access(event, root).allows(key, 'read'));
    return { definitions, problems, maps, engines, owners, defaultMap };
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return fail(event, 422, error.code, error.message, error.detail);
    }
    if (error instanceof OutsideRootError) {
      return fail(event, 403, 'outside_root', error.message, error.requested);
    }
    return fail(event, 500, 'read_failed', 'Не удалось собрать пользовательские карты', String(error));
  }
});
