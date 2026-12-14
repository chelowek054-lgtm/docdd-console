import { randomUUID } from 'node:crypto';
import { defineEventHandler, getRouterParam, readBody } from 'h3';

import { loadIndex } from '../../../../../utils/index-service';
import { destinations, type ViewLink, acceptMapV2Proposal, MAP_V2_TEMPLATES, mapV2Files, mapV2TemplateRules, needsConnectivityAcceptance, parseMapV2Input, prepareFacts, prepareMapV2Proposal } from '../../../../../lib/maps-v2';
import { fail } from '../../../../../utils/http';
import { mapsV2Access } from '../../../../../utils/maps-v2-access';
import { findProject } from '../../../../../utils/projects';

export default defineEventHandler(async (event) => {
  const project = await findProject(getRouterParam(event, 'id') ?? '');
  if (!project) return fail(event, 404, 'project_not_found', 'Проект не найден');
  const access = mapsV2Access(event, project.root);
  const root = project.root;
  const files = mapV2Files(root);
  const body = await readBody<Record<string, unknown> | null>(event);

  if (body?.action === 'accept') {
    if (access.agent) return fail(event, 403, 'human_review_required', 'Нужно подтверждение человеком');
    const id = body.id;
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || typeof body.viewedProposal !== 'string') {
      return fail(event, 400, 'invalid_proposal', 'Нужно указать просмотренное предложение');
    }
    const proposal = files.readProposal(id);
    if (!proposal || (proposal.author !== access.login && proposal.reviewer !== access.login)) {
      return fail(event, 404, 'proposal_not_found', 'Предложение не найдено');
    }
    if (!access.senior && !(proposal.operation === 'create' ? access.canCreate : access.allows(proposal.draft.id, 'read'))) {
      return fail(event, 403, 'map_read_forbidden', 'Нет доступа к предложению');
    }
    const currentRevision = files.read(proposal.draft.id)?.revision ?? null;
    const result = acceptMapV2Proposal(proposal, {
      actor: access.login, currentRevision, viewedProposal: body.viewedProposal, canApply: access.senior
    });
    if (!result.ok) return fail(event, result.code === 'forbidden' ? 403 : 409, result.code, 'Предложение нельзя подтвердить');
    return persist({ ...proposal, stage: result.stage });
  }

  const id = body?.id;
  if (body?.action === 'publish-link') {
    if (access.agent || typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)
      || !access.allows(id, 'read') || !access.allows(id, 'edit')) {
      return fail(event, 403, 'map_write_forbidden', 'Нет права предложить переход');
    }
    const current = files.read(id);
    if (!current || current.deletedAt || current.revision !== body.expected) return fail(event, 409, 'stale_map', 'Карта изменилась');
    const { label, node, edge, map, record, targetNode, targetEdge, revision } = body;
    if (typeof label !== 'string' || !label.trim() || label.length > 160 || (node && edge) || (targetNode && targetEdge)
      || (record && (map || targetNode || targetEdge || revision))
      || [node, edge, map, record, targetNode, targetEdge].some(value => value !== undefined && typeof value !== 'string')
      || (revision !== undefined && typeof revision !== 'number')) {
      return fail(event, 422, 'invalid_link', 'Проверьте адрес перехода');
    }
    const link: ViewLink = {
      from: { map: id, ...(typeof node === 'string' && { node }), ...(typeof edge === 'string' && { edge }) },
      ...(body.shared === true && { shared: true }),
      label: label.trim(),
      to: typeof record === 'string' ? { record } : {
        map: String(map ?? ''), ...(typeof targetNode === 'string' && { node: targetNode }),
        ...(typeof targetEdge === 'string' && { edge: targetEdge }), ...(typeof revision === 'number' && { revision })
      }
    };
    const { proposal } = prepareMapV2Proposal({
      id: randomUUID(), operation: 'publish-link', baseRevision: current.revision, author: access.login,
      ...(typeof body.reviewer === 'string' ? { reviewer: body.reviewer.trim() } : {}),
      draft: current, link
    }, MAP_V2_TEMPLATES[current.kind], 'human', access.senior);
    if (!proposal) return fail(event, 422, 'reviewer_required', 'Выберите другого уполномоченного проверяющего');
    return persist(proposal);
  }
  if (body?.action === 'publish-layout') {
    if (access.agent || typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(id) || !access.allows(id, 'edit')) {
      return fail(event, 403, 'map_write_forbidden', 'Нет права предложить раскладку');
    }
    const current = files.read(id);
    if (!current || current.deletedAt || current.revision !== body.expected) return fail(event, 409, 'stale_map', 'Карта изменилась');
    const scope = body.scope;
    const positions = body.positions;
    const allowed = new Set(current.graph.nodes.map(node => node.id));
    if (typeof scope !== 'string' || (scope !== 'root' && (!scope.startsWith('group:') || !allowed.has(scope.slice(6)))) ||
        !positions || typeof positions !== 'object' || Array.isArray(positions)) {
      return fail(event, 400, 'invalid_layout', 'Недопустимый уровень или раскладка');
    }
    const entries: [string, { x: number; y: number }][] = [];
    for (const [node, raw] of Object.entries(positions)) {
      const position = raw as { x?: unknown; y?: unknown } | null;
      if (!allowed.has(node) || typeof position?.x !== 'number' || typeof position?.y !== 'number' ||
          !Number.isFinite(position.x) || !Number.isFinite(position.y)) return fail(event, 400, 'invalid_layout', 'Недопустимые координаты');
      entries.push([node, { x: position.x, y: position.y }]);
    }
    const { proposal } = prepareMapV2Proposal({
      id: randomUUID(), operation: 'publish-layout', baseRevision: current.revision, author: access.login,
      ...(typeof body.reviewer === 'string' ? { reviewer: body.reviewer } : {}),
      draft: { ...current, actor: access.login, updatedAt: new Date().toISOString(),
        layout: { ...current.layout, [scope]: Object.fromEntries(entries) } }
    }, MAP_V2_TEMPLATES[current.kind], 'human', false);
    if (!proposal) return fail(event, 422, 'reviewer_required', 'Выберите другого уполномоченного проверяющего');
    return persist(proposal);
  }
  const input = parseMapV2Input(body);
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(id) || !input) {
    return fail(event, 400, 'invalid_map_input', 'Нужны ID, название, тип, граф и ожидаемая ревизия');
  }
  const current = files.read(id);
  const operation = body?.action === 'delete' ? 'delete' : current ? 'update' : 'create';
  if (operation === 'create' ? !access.canCreate : !access.allows(id, operation === 'delete' ? 'delete' : 'edit')) {
    return fail(event, 403, 'map_write_forbidden', 'Нет права на операцию');
  }
  if ((current?.revision ?? null) !== input.expected || current?.deletedAt || (current && current.kind !== input.kind)) {
    return fail(event, 409, 'stale_map', 'Карта изменилась');
  }
  if (operation === 'delete' && !current) return fail(event, 404, 'map_not_found', 'Карта не найдена');
  if (current && !prepareFacts(current, input.graph)) return fail(event, 422, 'observation_history', 'Добавьте новый замер. Сохранённые замеры изменять нельзя.');
  const time = new Date().toISOString();
  const draft = operation === 'delete' && current
    ? { ...current, deletedAt: time, updatedAt: time, actor: access.login }
    : { ...current, id, title: input.title, kind: input.kind, graph: input.graph, childLimit: input.childLimit,
        templateId: current?.templateId ?? input.kind, templateVersion: current?.templateVersion ?? '1', actor: access.login, updatedAt: time };
  const { proposal, findings } = prepareMapV2Proposal({
    id: randomUUID(), operation, baseRevision: input.expected, author: access.login, draft,
    ...(typeof body?.reviewer === 'string' ? { reviewer: body.reviewer } : {})
  }, current?.template ? mapV2TemplateRules(current.template) : MAP_V2_TEMPLATES[input.kind], access.agent || body?.origin === 'llm' ? 'llm' : 'human', access.senior && !access.agent);
  if (!proposal) return fail(event, 422, 'map_lint', 'Предложение не прошло проверку', JSON.stringify(findings));
  if (needsConnectivityAcceptance(findings) && body?.acceptDisconnected !== true) {
    return fail(event, 409, 'connectivity_ack_required', 'Подтвердите сохранение несвязанных элементов', JSON.stringify(findings));
  }
  return persist(proposal, findings);

  function persist(proposal: NonNullable<ReturnType<typeof prepareMapV2Proposal>['proposal']>, findings: unknown[] = []) {
    if (proposal.operation === 'publish-link') {
      const source = files.read(proposal.draft.id);
      if (!source || source.deletedAt || !proposal.link || !destinations(source, [proposal.link],
        (key, rev) => access.allows(key, 'read') ? files.atRevision(key, rev) : null,
        key => loadIndex(root).records.find(item => item.id === key && item.status === 'approved')?.title
      ).length) return fail(event, 422, 'invalid_link', 'Источник или цель недоступны');
      if (proposal.link.shared) {
        const { from, to } = proposal.link;
        const existing = files.links().filter(item => item.shared && 'map' in item.to);
        if (!from.node || !('map' in to) || !to.node || from.map === to.map ||
          existing.some(item => (item.from.map === from.map && item.from.node === from.node)
            || (item.from.map === to.map && item.from.node === to.node)
            || ('map' in item.to && item.to.map === from.map && item.to.node === from.node))) {
          return fail(event, 422, 'invalid_owner', 'Нужен один исходный узел другой карты без цепочки представлений');
        }
      }
      if (proposal.stage === 'apply') files.publishLink(proposal.link);
    } else if (proposal.stage === 'apply') {
      if (proposal.operation === 'create' && proposal.draft.kind !== 'custom' &&
          files.list().some(map => !map.deletedAt && map.kind === proposal.draft.kind)) {
        return fail(event, 409, 'map_kind_exists', 'Карта этого типа уже существует');
      }
      if (!files.save(proposal.draft, proposal.baseRevision)) return fail(event, 409, 'stale_map', 'Карта изменилась');
    }
    files.saveProposal(proposal);
    return { proposal, findings };
  }
});
