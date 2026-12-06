import { defineEventHandler } from 'h3';

import { getProvider } from '../../../lib/llm-provider';
import { codexOrchestratorModel, orchestrationSettings } from '../../../lib/orchestration';
import { fail } from '../../../utils/http';
import { syncProviders } from '../../../utils/llm-providers';
import { loadLlmSettings } from '../../../utils/llm-settings';

export default defineEventHandler(async (event) => {
  const user = (event.context as { user?: { admin?: unknown } }).user;
  if (user && user.admin !== true) return fail(event, 403, 'forbidden', 'Проверку запускает администратор');
  await syncProviders();
  const settings = await loadLlmSettings();
  const { orchestratorId, executors, reasoning, executorReasoning } = orchestrationSettings(settings);
  const orchestrator = getProvider(orchestratorId);
  if (!orchestrator || !(await orchestrator.availability()).available) {
    return fail(event, 409, 'orchestrator_unavailable', 'Выберите и сохраните проверенного оркестратора');
  }

  const candidates = new Map<string, NonNullable<ReturnType<typeof getProvider>>>();
  for (const { providerId } of executors) {
    const provider = getProvider(providerId);
    if (provider?.kind === 'chat' && (await provider.availability()).available) {
      candidates.set(providerId, provider);
    }
  }
  if (!candidates.size) return fail(event, 409, 'executor_unavailable', 'Добавьте в пул проверенную API-модель и сохраните настройки');
  const choice = await orchestrator.ask({
    ...(orchestratorId === 'codex-cli' ? { model: codexOrchestratorModel } : {}),
    ...(reasoning ? { effort: reasoning } : {}),
    prompt: `Without using tools, pick one executor for 2 + 2 from ${JSON.stringify([...candidates.keys()])}. Reply with its exact ID only.`,
    access: 'none', maxOutputTokens: 24, timeoutMs: 45000
  });
  if (!choice.ok) return fail(event, 502, 'orchestrator_failed', `Выбор исполнителя · ${orchestrator.label}: ${choice.failure.message}`);
  const executor = candidates.get(choice.answer.trim());
  if (!executor) return fail(event, 422, 'executor_not_selected', `${orchestrator.label}: получен ответ вне списка исполнителей. Попробуйте повторить проверку.`);
  const profile = executors.find((item) => item.providerId === executor.id);
  const maxOutputTokens = Math.min(256, profile?.tokenLimit ?? 256);
  const result = await executor.ask({ prompt: '2+2? Reply only 4.', access: 'none', maxOutputTokens, timeoutMs: 15000,
    ...(executorReasoning ? { effort: executorReasoning } : {}) });
  const route = `${orchestrator.label} → ${executor.label}`;
  if (!result.ok) {
    const hint = result.failure.code === 'empty' ? ` Лимит ответа: ${maxOutputTokens} токенов. Проверьте предел в профиле исполнителя.` : '';
    return fail(event, 502, `executor_${result.failure.code}`, `${route}. Запрос исполнителю: ${result.failure.message}${hint}`);
  }
  if (result.answer.trim() !== '4') {
    const preview = result.answer.replace(/[^0-9\s.,+*=/!?()−-]/gu, '•').replace(/\s+/g, ' ').slice(0, 48);
    return fail(event, 422, 'unexpected_answer', `${route}. Ожидалось «4», получено «${preview}». Текстовые символы скрыты.`);
  }
  return {
    ok: true,
    orchestrator: orchestrator.label,
    executor: executor.label,
    ...(result.usage ? { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens } : {})
  };
});
