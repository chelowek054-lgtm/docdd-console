import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { H3Event } from 'h3';

import trial from '../server/api/llm/models/orchestration-test.post';

const { choose, execute, orchestratorId } = vi.hoisted(() => ({ choose: vi.fn(), execute: vi.fn(), orchestratorId: vi.fn() }));
vi.mock('../server/utils/llm-providers', () => ({ syncProviders: vi.fn() }));
vi.mock('../server/utils/llm-settings', () => ({ loadLlmSettings: vi.fn() }));
vi.mock('../server/lib/orchestration', () => ({
  codexOrchestratorModel: 'gpt-6.2-sol',
  orchestrationSettings: () => ({ orchestratorId: orchestratorId(), executors: [{ providerId: 'deepseek' }], reasoning: 'high', executorReasoning: 'low' })
}));
vi.mock('../server/lib/llm-provider', () => ({
  getProvider: (id: string) => ({
    id, label: id, kind: id === 'codex-cli' ? 'agent' : 'chat',
    availability: () => ({ available: true }),
    ask: id === 'codex-cli' ? choose : execute
  })
}));
vi.mock('../server/utils/http', () => ({ fail: (_event: unknown, _status: number, code: string) => ({ error: code }) }));

describe('микропроба оркестрации', () => {
  const event = { context: {} } as H3Event;
  beforeEach(() => {
    choose.mockReset();
    execute.mockReset();
    orchestratorId.mockReset().mockReturnValue('codex-cli');
  });

  it('использует одно API-подключение в двух ролях', async () => {
    orchestratorId.mockReturnValue('deepseek');
    execute.mockResolvedValueOnce({ ok: true, answer: 'deepseek' })
      .mockResolvedValueOnce({ ok: true, answer: '4' });

    expect(await trial(event)).toMatchObject({ ok: true, orchestrator: 'deepseek', executor: 'deepseek' });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute).toHaveBeenNthCalledWith(1, expect.objectContaining({ effort: 'high' }));
    expect(execute).toHaveBeenNthCalledWith(2, expect.objectContaining({ effort: 'low' }));
  });

  it('отправляет выбранному исполнителю один короткий запрос', async () => {
    choose.mockResolvedValue({ ok: true, answer: 'deepseek\n' });
    execute.mockResolvedValue({ ok: true, answer: '4', usage: { inputTokens: 10, outputTokens: 1 } });

    expect(await trial(event)).toMatchObject({ ok: true, executor: 'deepseek', outputTokens: 1 });
    expect(choose).toHaveBeenCalledTimes(1);
    expect(choose).toHaveBeenCalledWith(expect.objectContaining({ effort: 'high' }));
    expect(execute).toHaveBeenCalledExactlyOnceWith({
      prompt: '2+2? Reply only 4.', access: 'none', maxOutputTokens: 256, timeoutMs: 15000, effort: 'low'
    });
  });

  it('не вызывает исполнителя при недопустимом выборе', async () => {
    choose.mockResolvedValue({ ok: true, answer: 'another-provider' });

    expect(await trial(event)).toEqual({ error: 'executor_not_selected' });
    expect(execute).not.toHaveBeenCalled();
  });

  it.each(['timeout', 'unauthorized', 'empty'])('показывает этап и причину %s', async (code) => {
    choose.mockResolvedValue({ ok: true, answer: 'deepseek' });
    execute.mockResolvedValue({ ok: false, failure: { code, message: 'Причина' } });
    expect(await trial(event)).toEqual({ error: `executor_${code}` });
  });

  it('отличает ошибку формата от отказа API', async () => {
    choose.mockResolvedValue({ ok: true, answer: 'deepseek' });
    execute.mockResolvedValue({ ok: true, answer: '4.' });
    expect(await trial(event)).toEqual({ error: 'unexpected_answer' });
  });
});
