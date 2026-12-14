import { defineEventHandler, getRouterParam, readBody } from 'h3';

import { lintMapV2, MAP_V2_TEMPLATES, mapV2Files, mapV2TemplateRules, needsConnectivityAcceptance, parseMapV2Input, prepareFacts } from '../../../../lib/maps-v2';
import { fail, failWith } from '../../../../utils/http';
import { canReadMapsV2 } from '../../../../utils/maps-v2-access';
import { findProject } from '../../../../utils/projects';

export default defineEventHandler(async (event) => {
  const project = await findProject(getRouterParam(event, 'id') ?? '');
  if (!project) return fail(event, 404, 'project_not_found', 'Проект не найден');
  const user = event.context['user'] as { login?: string; agent?: boolean } | undefined;
  if (!canReadMapsV2(event) || user?.agent) return fail(event, 403, 'map_write_forbidden', 'Прямое сохранение доступно администратору и архитектору');
  const id = getRouterParam(event, 'mapId') ?? '';
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) return fail(event, 400, 'invalid_map_id', 'Недопустимый ID карты');
  const body = await readBody<{ acceptDisconnected?: unknown } | null>(event);
  const input = parseMapV2Input(body);
  if (!input) return fail(event, 400, 'invalid_map_input', 'Нужны название, тип, граф и ожидаемая ревизия');
  const files = mapV2Files(project.root);
  const current = files.read(id);
  if ((current?.revision ?? null) !== input.expected || current?.deletedAt) return fail(event, 409, 'stale_map', 'Карта изменилась');
  if (current && current.kind !== input.kind) return fail(event, 409, 'immutable_kind', 'Тип существующей карты нельзя изменить');
  if (!current && input.kind !== 'custom' && files.list().some(map => map.kind === input.kind && !map.deletedAt)) {
    return fail(event, 409, 'map_kind_exists', 'Карта этого типа уже существует');
  }
  if (current && !prepareFacts(current, input.graph)) return fail(event, 422, 'observation_history', 'Добавьте новый замер. Сохранённые замеры изменять нельзя.');
  const findings = lintMapV2(input.graph, current?.template ? mapV2TemplateRules(current.template) : MAP_V2_TEMPLATES[input.kind], current ? 'update' : 'create', input.childLimit);
  if (findings.some(item => item.severity === 'error')) {
    return failWith(event, 422, 'map_lint', 'Карта не прошла проверку', findings.map(item => ({
      code: item.code, message: `${item.path}: ${item.message}`
    })));
  }
  if (needsConnectivityAcceptance(findings) && body?.acceptDisconnected !== true) {
    return fail(event, 409, 'connectivity_ack_required', 'Подтвердите сохранение несвязанных элементов', JSON.stringify(findings));
  }
  const saved = files.save({
    ...current, id, title: input.title, kind: input.kind, graph: input.graph, childLimit: input.childLimit,
    templateId: current?.templateId ?? input.kind, templateVersion: current?.templateVersion ?? '1', actor: user?.login ?? 'local', updatedAt: new Date().toISOString()
  }, input.expected);
  if (!saved) return fail(event, 409, 'stale_map', 'Карта изменилась');
  return { map: saved, findings };
});
