import { defineEventHandler, getRouterParam, readBody } from 'h3';

import { mapV2Files, type MapV2Grant } from '../../../../lib/maps-v2';
import { readManifest } from '../../../../lib/workspace';
import { fail } from '../../../../utils/http';
import { mapsV2Access } from '../../../../utils/maps-v2-access';
import { findProject } from '../../../../utils/projects';

const rights = ['read', 'edit', 'delete'] as const;
type Right = typeof rights[number];
const isRight = (value: unknown): value is Right => rights.some(right => right === value);

export default defineEventHandler(async (event) => {
  const project = await findProject(getRouterParam(event, 'id') ?? '');
  if (!project) return fail(event, 404, 'project_not_found', 'Проект не найден');
  const access = mapsV2Access(event, project.root);
  if (!access.senior || access.agent) return fail(event, 403, 'forbidden', 'Нет права управлять картами');
  const body = await readBody<{ login?: unknown; create?: unknown; maps?: unknown } | null>(event);
  const { login, create, maps } = body ?? {};
  if (typeof login !== 'string' || typeof create !== 'boolean' || !maps || typeof maps !== 'object' || Array.isArray(maps)) {
    return fail(event, 400, 'invalid_grant', 'Нужны аккаунт, право создания и разрешения карт');
  }
  if (!(readManifest(project.root).team ?? []).some(member => member.login === login)) {
    return fail(event, 404, 'member_not_found', 'Пользователь не входит в команду проекта');
  }
  const files = mapV2Files(project.root);
  const known = new Set(files.list().map(map => map.id));
  const entries: [string, Right[]][] = [];
  for (const [id, values] of Object.entries(maps)) {
    if (!known.has(id) || !Array.isArray(values) || !values.every(isRight)) {
      return fail(event, 400, 'invalid_grant', 'Неизвестная карта или разрешение');
    }
    if (values.length) entries.push([id, [...new Set(values)]]);
  }
  const grant: MapV2Grant = { login, create, maps: Object.fromEntries(entries) };
  files.saveGrants([...files.grants().filter(item => item.login !== login), grant]);
  return { grant };
});
