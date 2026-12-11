import { defineEventHandler, getRouterParam, readBody } from 'h3';

import { lintMapV2, mapV2Files, mapV2TemplateRules, parseMapV2Template } from '../../../../../lib/maps-v2';
import { fail, failWith } from '../../../../../utils/http';
import { mapsV2Access } from '../../../../../utils/maps-v2-access';
import { findProject } from '../../../../../utils/projects';

export default defineEventHandler(async (event) => {
  const project = await findProject(getRouterParam(event, 'id') ?? '');
  if (!project) return fail(event, 404, 'project_not_found', 'Проект не найден');
  const access = mapsV2Access(event, project.root);
  if (!access.senior || access.agent) return fail(event, 403, 'forbidden', 'Нет права менять шаблон');
  const id = getRouterParam(event, 'mapId') ?? '';
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) return fail(event, 400, 'invalid_map_id', 'Недопустимый ID карты');
  const body = await readBody<{ expected?: unknown; template?: unknown } | null>(event);
  const template = parseMapV2Template(body?.template);
  if (!template) return fail(event, 400, 'invalid_template', 'Проверьте типы, формы и цвета шаблона');
  const files = mapV2Files(project.root);
  const current = files.read(id);
  if (!current || current.deletedAt) return fail(event, 404, 'map_not_found', 'Карта не найдена');
  if (current.revision !== body?.expected) return fail(event, 409, 'stale_map', 'Карта изменилась');
  const findings = lintMapV2(current.graph, mapV2TemplateRules(template), 'update', current.childLimit);
  const errors = findings.filter(item => item.severity === 'error');
  if (errors.length) return failWith(event, 422, 'map_lint', 'Шаблон несовместим с картой', errors.map(item => ({
    code: item.code, message: `${item.path}: ${item.message}`
  })));
  const map = files.save({ ...current, template, templateId: `${id}-template`,
    templateVersion: String(current.revision + 1), updatedAt: new Date().toISOString(), actor: access.login }, current.revision);
  if (!map) return fail(event, 409, 'stale_map', 'Карта изменилась');
  return { map, findings };
});
