import { defineEventHandler, getRouterParam, readBody } from 'h3';

import { mapV2Files } from '../../../../lib/maps-v2';
import { authEnabled } from '../../../../utils/auth';
import { fail } from '../../../../utils/http';
import { findProject } from '../../../../utils/projects';

export default defineEventHandler(async (event) => {
  const user = event.context['user'] as { admin?: boolean; agent?: boolean; login?: string } | undefined;
  if (authEnabled() && (!user?.admin || user.agent)) return fail(event, 403, 'forbidden', 'Восстановление доступно администратору');
  const project = await findProject(getRouterParam(event, 'id') ?? '');
  if (!project) return fail(event, 404, 'project_not_found', 'Проект не найден');
  const body = await readBody<{ id?: unknown; expected?: unknown } | null>(event);
  if (typeof body?.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(body.id)) return fail(event, 400, 'invalid_map_id', 'Недопустимый ID карты');
  const files = mapV2Files(project.root);
  const current = files.read(body.id);
  if (!current?.deletedAt) return fail(event, 404, 'map_not_found', 'Удалённая карта не найдена');
  if (current.revision !== body.expected) return fail(event, 409, 'stale_map', 'Карта изменилась');
  if (current.kind !== 'custom' && files.list().some(map => !map.deletedAt && map.kind === current.kind)) {
    return fail(event, 409, 'map_kind_exists', 'Другая карта этого типа уже активна');
  }
  const { deletedAt: _deletedAt, ...restored } = current;
  return { map: files.save({ ...restored, actor: user?.login ?? 'local', updatedAt: new Date().toISOString() }, current.revision) };
});
