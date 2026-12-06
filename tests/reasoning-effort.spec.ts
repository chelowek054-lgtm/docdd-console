import { expect, it, vi } from 'vitest';

import { reasoningEffort, reasoningEfforts } from '../server/lib/reasoning-effort';
import { CodexCliProvider } from '../server/utils/llm-agents';

it.each(reasoningEfforts)('passes the %s effort to Codex CLI', async (effort) => {
  const run = vi.fn().mockResolvedValue({ code: 0, stdout: 'OK', stderr: '' });
  const result = await new CodexCliProvider().ask('Test', { access: 'none', model: 'gpt-6.2-sol', effort, run });
  expect(result.ok).toBe(true);
  expect(run.mock.calls[0]?.[1]).toEqual(['exec', '--sandbox', 'read-only', '--model', 'gpt-6.2-sol', '-c', `model_reasoning_effort="${effort}"`, '--', '-']);
  expect(run.mock.calls[0]?.[2]).toBe('Test');
});

it('rejects effort strings outside the recognized levels', () => {
  expect(reasoningEffort('slow')).toBeUndefined();
  expect(reasoningEffort('max')).toBe('max');
});
