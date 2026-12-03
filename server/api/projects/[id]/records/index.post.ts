import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { defineEventHandler, getRouterParam, readBody } from 'h3';

import { analyze } from '../../../../lib/analyze';
import { dropCache } from '../../../../lib/cache';
import { targetPath } from '../../../../lib/import';
import { OutsideRootError, normalizeRoot, resolveInside } from '../../../../lib/paths';
import { isRecordType, nextId, recordTemplate } from '../../../../lib/scaffold';
import { LINK_KINDS, type LinkKind, type RecordType } from '../../../../lib/types';
import { DEVELOPMENT_DIR, WorkspaceError, readWorkspace } from '../../../../lib/workspace';
import { fail } from '../../../../utils/http';
import { loadIndex } from '../../../../utils/index-service';
import { findProject } from '../../../../utils/projects';
import { journalNow } from '../../../../utils/record-write';
import { releaseScope } from '../../../../lib/overview';

/**
 * Создание записи из шаблона. Идентификатор выдаёт сервер — следующий
 * свободный: номера не переиспользуются, поэтому выбрать его нельзя.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? '';
  const project = await findProject(id);
  if (!project) {
    return fail(event, 404, 'project_not_found', `Проект \`${id}\` не найден в списке`);
  }

  const body = await readBody<{
    type?: unknown; title?: unknown; owner?: unknown; links?: unknown; kind?: unknown; change?: unknown; body?: unknown;
    summary?: unknown; source?: unknown; fetched?: unknown; environment?: unknown; build?: unknown; scope?: unknown;
  }>(event);
  const type = typeof body?.type === 'string' ? body.type : '';
  const title = typeof body?.title === 'string' ? body.title.trim() : '';

  if (!isRecordType(type)) {
    return fail(event, 400, 'type_invalid', `Тип \`${type}\` не из списка контракта`);
  }
  if (!title) {
    return fail(event, 400, 'title_required', 'Без заголовка запись не найти в списке');
  }

  try {
    const root = normalizeRoot(project.root);
    const workspace = readWorkspace(root);
    const analysis = analyze({ files: workspace.files, manifest: workspace.manifest });
    const scope = type === 'release' ? releaseScope(body?.scope) : null;
    if (scope) {
      const types = new Map(analysis.records.map((record) => [record.id, record.type]));
      if (scope.tasks.some((id) => types.get(id) !== 'task') || scope.requirements.some((id) => types.get(id) !== 'requirement')
        || scope.checks.some((id) => types.get(id) !== 'verification')) {
        return fail(event, 400, 'scope_invalid', 'Объём содержит неизвестные записи или записи другого типа');
      }
    }

    const recordType: RecordType = type;
    const recordId = nextId(recordType, analysis.records.map((record) => record.id));
    const relative = targetPath(DEVELOPMENT_DIR, workspace.manifest.paths ?? {}, recordType, recordId, title);
    const absolute = resolveInside(root, relative);

    if (existsSync(absolute)) {
      return fail(event, 409, 'record_exists', `По пути \`${relative}\` уже есть файл`);
    }

    const template = recordTemplate({
      id: recordId,
      type: recordType,
      title,
      ...(scope ? { releaseScope: scope } : {}),
      today: journalNow(root),
      ...(typeof body?.owner === 'string' && body.owner ? { owner: body.owner } : {}),
      ...(typeof body?.kind === 'string' && body.kind ? { kind: body.kind } : {}),
      ...(typeof body?.change === 'string' && body.change ? { change: body.change } : {}),
      // Справка (docs/13-reference.md): строка для индекса, откуда взято и когда.
      ...(type === 'reference' && typeof body?.summary === 'string' ? { summary: body.summary.trim() } : {}),
      ...(type === 'reference' && typeof body?.source === 'string' && body.source ? { source: body.source } : {}),
      ...(type === 'reference' && typeof body?.fetched === 'string' && body.fetched ? { fetched: body.fetched } : {}),
      // Готовый текст раздела — только у задачи: так «Починить нарушения» кладёт список из проверки.
      // Проектный документ несёт готовый блок токенов (конструктор тем, импорт из Figma) — тоже.
      ...((type === 'defect' || type === 'release') && typeof body?.environment === 'string' && body.environment ? { environment: body.environment } : {}),
      ...(type === 'defect' && typeof body?.build === 'string' && body.build ? { build: body.build } : {}),
      ...((type === 'task' || type === 'design' || type === 'defect') && typeof body?.body === 'string' && body.body.trim() ? { body: body.body } : {}),
      links: asLinks(body?.links)
    });

    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, template, 'utf8');
    dropCache(root);

    const index = loadIndex(root, true);
    const record = index.records.find((item) => item.id === recordId);
    return { record, path: relative };
  } catch (error) {
    if (error instanceof OutsideRootError) {
      return fail(event, 403, 'outside_root', error.message, error.requested);
    }
    if (error instanceof WorkspaceError) {
      return fail(event, 422, error.code, error.message, error.detail);
    }
    return fail(event, 500, 'create_failed', 'Не удалось создать запись', String(error));
  }
});

function asLinks(value: unknown): Partial<Record<LinkKind, string[]>> {
  const links: Partial<Record<LinkKind, string[]>> = {};
  if (value === null || typeof value !== 'object') return links;
  const source = value as Record<string, unknown>;
  for (const kind of LINK_KINDS) {
    const ids = source[kind];
    if (Array.isArray(ids)) {
      const clean = ids.filter((item): item is string => typeof item === 'string' && item !== '');
      if (clean.length > 0) links[kind] = clean;
    }
  }
  return links;
}
