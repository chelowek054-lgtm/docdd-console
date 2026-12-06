import { afterEach, expect, it, vi } from 'vitest';
import type { H3Event } from 'h3';

import catalog from '../server/api/llm/models/catalog.post';

const { readBody } = vi.hoisted(() => ({ readBody: vi.fn() }));
vi.mock('h3', () => ({ defineEventHandler: (handler: unknown) => handler, readBody }));
vi.mock('../server/utils/http', () => ({ fail: (_event: unknown, status: number) => ({ status }) }));

afterEach(() => vi.unstubAllGlobals());

it('rejects arbitrary addresses without sending a request', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  readBody.mockResolvedValue({ preset: 'http://localhost:8080', key: 'dummy' });
  expect(await catalog({ context: {} } as H3Event)).toEqual({ status: 400 });
  expect(fetch).not.toHaveBeenCalled();
});

it('loads unique model IDs from a fixed catalog without following redirects', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [{ id: 'b' }, { id: 'a' }, { id: 'a' }] }) });
  vi.stubGlobal('fetch', fetch);
  readBody.mockResolvedValue({ preset: 'openrouter', key: 'dummy', baseUrl: 'http://localhost:8080' });
  expect(await catalog({ context: {} } as H3Event)).toEqual({ models: ['a', 'b'] });
  expect(fetch).toHaveBeenCalledExactlyOnceWith('https://openrouter.ai/api/v1/models', expect.objectContaining({
    redirect: 'error', headers: { Authorization: 'Bearer dummy' }
  }));
});
