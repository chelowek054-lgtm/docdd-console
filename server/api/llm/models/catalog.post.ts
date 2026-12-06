import { defineEventHandler, readBody } from 'h3';

import { fail } from '../../../utils/http';

const endpoints = {
  openai: 'https://api.openai.com/v1/models',
  anthropic: 'https://api.anthropic.com/v1/models',
  openrouter: 'https://openrouter.ai/api/v1/models',
  deepseek: 'https://api.deepseek.com/models'
};

export default defineEventHandler(async (event) => {
  const user = (event.context as { user?: { admin?: unknown } }).user;
  if (user && user.admin !== true) return fail(event, 403, 'forbidden', 'Каталог моделей доступен администратору');
  const body = await readBody<{ preset?: unknown; key?: unknown }>(event);
  if (typeof body?.preset !== 'string' || !Object.hasOwn(endpoints, body.preset)) {
    return fail(event, 400, 'catalog_unavailable', 'Для этого подключения введите имя модели вручную');
  }
  const preset = body.preset as keyof typeof endpoints;
  const key = typeof body.key === 'string' ? body.key.trim() : '';
  const headers: Record<string, string> = preset === 'anthropic'
    ? { 'anthropic-version': '2023-06-01', ...(key ? { 'x-api-key': key } : {}) }
    : key ? { Authorization: `Bearer ${key}` } : {};
  try {
    const response = await fetch(endpoints[preset], { headers, redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!response.ok) return fail(event, 502, 'catalog_unavailable', 'Провайдер не отдал список моделей');
    const data = (await response.json()) as { data?: { id?: unknown }[] };
    const models = Array.isArray(data.data) ? data.data.flatMap((item) => typeof item?.id === 'string' ? [item.id] : []) : [];
    return { models: [...new Set(models)].sort() };
  } catch {
    return fail(event, 502, 'catalog_unavailable', 'Провайдер не отдал список моделей');
  }
});
