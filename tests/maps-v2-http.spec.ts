import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, createRouter, eventHandler, getHeader, toWebHandler } from 'h3';
import { expect, it, vi } from 'vitest';

import readMap from '../server/api/projects/[id]/maps-v2/[mapId].get';
import saveTemplate from '../server/api/projects/[id]/maps-v2/[mapId]/template.put';
import submitProposal from '../server/api/projects/[id]/maps-v2/proposals/index.post';
import { mapV2Files } from '../server/lib/maps-v2';

const fixture = vi.hoisted(() => ({ root: '' }));
vi.mock('../server/utils/projects', () => ({ findProject: () => ({ root: fixture.root }) }));
vi.mock('../server/utils/auth', () => ({ authEnabled: () => true }));

it('publishes canvas edits and team layout only after review, then validates template changes', async () => {
  fixture.root = mkdtempSync(join(tmpdir(), 'docdd-maps-v2-http-'));
  try {
    const files = mapV2Files(fixture.root);
    const graph = { nodes: [{ id: 'group', type: 'group', title: 'Initial' }], edges: [] };
    const draft = { id: 'sample', kind: 'custom' as const, title: 'Sample', graph, childLimit: 13,
      templateId: 'custom', templateVersion: '1', updatedAt: '2026-12-11', actor: 'senior' };
    files.save(draft, null);
    files.saveGrants([{ login: 'editor', create: false, maps: { sample: ['read', 'edit'] } }]);

    const app = createApp();
    const base = '/projects/project/maps-v2';
    app.use(eventHandler(event => {
      const login = getHeader(event, 'x-test-user');
      event.context.user = { login, roles: login === 'senior' ? ['architect'] : [] };
    }));
    app.use(createRouter()
      .get('/projects/:id/maps-v2/:mapId', readMap)
      .put('/projects/:id/maps-v2/:mapId/template', saveTemplate)
      .post('/projects/:id/maps-v2/proposals', submitProposal));
    const handle = toWebHandler(app);
    function request(login: string, method: string, path: string, body?: unknown) {
      return handle(new Request('http://localhost' + base + path, {
        method, headers: { 'x-test-user': login, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      }));
    }
    const proposed = await request('editor', 'POST', '/proposals', {
      ...draft, expected: 1, reviewer: 'senior',
      graph: { ...graph, nodes: [{ ...graph.nodes[0], title: 'Edited on canvas' }] }
    });
    expect(proposed.status).toBe(200);
    const { proposal } = await proposed.json() as { proposal: { id: string } };
    const accept = (login: string, id: string) => request(login, 'POST', '/proposals', {
      action: 'accept', id, viewedProposal: id
    });
    expect((await accept('editor', proposal.id)).status).toBe(403);
    expect(await (await request('editor', 'GET', '/sample')).json()).toMatchObject({
      map: { revision: 1 }, slice: { nodes: [{ title: 'Initial' }] }
    });
    expect((await accept('senior', proposal.id)).status).toBe(200);

    const positions = { group: { x: 120, y: 80 } };
    const layout = await request('editor', 'POST', '/proposals', {
      action: 'publish-layout', id: 'sample', expected: 2, scope: 'root', positions, reviewer: 'senior'
    });
    expect(layout.status).toBe(200);
    expect(files.read('sample')?.layout).toBeUndefined();
    const { proposal: layoutProposal } = await layout.json() as { proposal: { id: string } };
    expect((await accept('senior', layoutProposal.id)).status).toBe(200);

    const template = { title: 'Notation', nodes: [{ id: 'group', title: 'Group', color: '#334455', shape: 'package' }],
      edges: [], requireNodeDescriptions: false, requireEdgeDescriptions: false };
    const templatePath = '/sample/template';
    expect((await request('editor', 'PUT', templatePath, { expected: 3, template })).status).toBe(403);
    expect((await request('senior', 'PUT', templatePath, {
      expected: 3, template: { ...template, requireNodeDescriptions: true }
    })).status).toBe(422);
    expect((await request('senior', 'PUT', templatePath, { expected: 3, template })).status).toBe(200);
    expect(await (await request('editor', 'GET', '/sample?view=full')).json()).toMatchObject({
      map: { revision: 4, template, layout: { root: positions } },
      graph: { nodes: [{ title: 'Edited on canvas' }] }
    });
  } finally {
    rmSync(fixture.root, { recursive: true, force: true });
  }
});
