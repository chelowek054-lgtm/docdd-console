import { defineEventHandler, readBody } from 'h3';
import { useStorage } from 'nitropack/runtime';

import { askRouted } from '../../utils/llm-gateway';
import { ask } from '../../utils/llm';
import { feedStream } from '../../utils/job-feeds';
import { fail } from '../../utils/http';
import { findProject } from '../../utils/projects';
import { sharedDenied } from '../../utils/mode';
import { chatOverview } from '../../lib/project-chat/overview';
import { loadIndex } from '../../utils/index-service';
import { chatArchitecture } from '../../lib/project-chat/architecture';
import { reasoningEffort } from '../../lib/reasoning-effort';
import { codexOrchestratorModel, orchestrationSettings } from '../../lib/orchestration';
import { loadLlmSettings } from '../../utils/llm-settings';

/**
 * Один запрос к модели через Claude Code. Ответ идёт лентой событий: видно, что
 * модель делает, пока она это делает (docs/04-ui.md). Приложение по-прежнему
 * ничего не применяет — решает человек
 * (docs/adr/0008-llm-through-claude-code.md).
 */
export default defineEventHandler(async (event) => {
  const denied = sharedDenied(event, 'Свободный запрос к модели'); if (denied) return denied; const body = await readBody<{ prompt?: unknown; projectId?: unknown; tools?: unknown; contextTokens?: unknown; trace?: unknown; projectChat?: unknown; architecture?: unknown; providerId?: unknown; reasoning?: unknown }>(event);
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  const projectId = typeof body?.projectId === 'string' ? body.projectId : '';
  const orchestration = body?.projectChat === true && typeof body.providerId === 'string'
    ? orchestrationSettings(await loadLlmSettings()) : undefined;
  const effort = orchestration && orchestration.orchestratorId === body?.providerId
    ? reasoningEffort(body?.reasoning) ?? orchestration.reasoning
    : body?.tools === false && (!body.projectChat || body.providerId === 'claude-code') ? 'low' : undefined;

  if (!prompt) {
    return fail(event, 400, 'prompt_required', 'Пустой запрос отправлять незачем');
  }
  if (prompt.length > 500_000) {
    return fail(event, 400, 'prompt_too_large', 'Запрос больше 500 000 знаков: сузьте фильтр на экране');
  }

  // Модель работает в корне проекта, а не в папке сервера: иначе она разберёт
  // не тот код. Путь берётся из списка проектов, а не из запроса браузера.
  const project = await findProject(projectId);
  if (body?.projectChat === true && !project) return fail(event, 404, 'project_not_found', 'Проект не найден');
  const system = body?.projectChat === true ? await useStorage('assets:prompts').getItem<string>('project-chat.md') : null;
  if (body?.projectChat === true && !system) return fail(event, 500, 'chat_prompt_missing', 'Системная инструкция чата недоступна');
  const input = system && project
    ? [
        `Сводка локального индекса (порядок задач и фаз DocDD):\n${JSON.stringify(chatOverview(loadIndex(project.root).records))}`,
        body?.architecture === true ? `Сверка подтверждённых карт System Design и кодовой базы: ${JSON.stringify(chatArchitecture(project.root))}. Статусы стратегии приведены как отдельные сведения карты. Пустой отчёт или отсутствие карты не доказывают соответствие всего кода проекту.` : '',
        prompt
      ].filter(Boolean).join('\n\n')
    : prompt;
  const stream = feedStream(event, projectId);

  let provider: string | undefined;
  const onProvider = body?.trace === true ? (label: string) => {
    provider = label;
    stream.send('action', { kind: 'action', text: label });
  } : undefined;
  const result: Awaited<ReturnType<typeof ask>> = await askRouted('ask', { projectId, user: ((event.context as { user?: { login?: string } }).user?.login) ?? 'local', onJob: (id) => stream.queued(id), onProvider,
    ...(orchestration?.orchestratorId === 'codex-cli' && body?.providerId === 'codex-cli' ? { model: codexOrchestratorModel } : {})
  }, input, {
    ...(project ? { cwd: project.root } : {}),
    ...(system ? { system } : {}),
    ...(body?.projectChat === true && typeof body.providerId === 'string' ? { providerId: body.providerId } : {}),
    // Сигнал соединения не передаём: обновление страницы не отменяет задание (ADR-0034), отмена — DELETE ленты или очереди.
    // Этот запрос спрашивает, а не чинит: до подтверждения человеком в
    // проекте не должно измениться ничего (adr/0010).
    // Запрос, которому всё нужное уже подставлено (порядок по важности), идёт без инструментов.
    access: body?.projectChat === true || body?.tools === false ? 'none' : 'read',
    // Там же рассуждать долго незачем: 115 с на запросе в 14 тысяч знаков против 19 с при низком усилии.
    ...(effort ? { effort } : {}),
    onEvent: (modelEvent) => stream.send(modelEvent.kind, modelEvent)
  });

  if (!result.ok) {
    // Заголовки ушли вместе с первым событием — код ответа менять поздно, и
    // причина едет тем же путём, что и всё остальное.
    stream.send('error', { error: { ...result.failure, code: `llm_${result.failure.code}` } });
    stream.close();
    return;
  }

  const contextTokens = Array.isArray(body?.contextTokens)
    ? body.contextTokens.filter((token): token is string => typeof token === 'string').slice(0, 32) : [];
  stream.send('done', { answer: result.answer, ms: result.ms, ...(provider ? { provider } : {}), ...(contextTokens.length ? { contextTokens } : {}) });
  stream.close();
});
