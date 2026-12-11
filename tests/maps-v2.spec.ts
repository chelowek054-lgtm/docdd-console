import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, it } from 'vitest';
import { acceptMapV2Proposal, afterInitiatorReview, initialReviewStage, lintMapV2, mapV2Files, prepareMapV2Proposal, readMapV2Slice, type MapV2Graph } from '../server/lib/maps-v2';

const rules = { nodeTypes: ['group', 'item'], edgeTypes: ['uses'] };

it('counts links between descendants as links between groups and warns about isolated leaves', () => {
  const graph: MapV2Graph = {
    nodes: [
      { id: 'a', title: 'A', type: 'group' }, { id: 'b', title: 'B', type: 'group' },
      { id: 'c', title: 'C', type: 'group' },
      { id: 'a1', title: 'A1', parent: 'a', type: 'item' },
      { id: 'b1', title: 'B1', parent: 'b', type: 'item' },
      { id: 'c1', title: 'C1', parent: 'c', type: 'item' }
    ],
    edges: [
      { id: 'ab', from: 'a1', to: 'b1', type: 'uses' },
      { id: 'self', from: 'c1', to: 'c1', type: 'uses' }
    ]
  };
  expect(lintMapV2(graph, rules, 'update').map(({ code, id }) => [code, id])).toEqual([
    ['isolated_node', 'c1'], ['disconnected_root', 'c']
  ]);
});

it('requires the initiator and the designated reviewer to accept the same revision', () => {
  const { proposal } = prepareMapV2Proposal({
    id: 'p1', operation: 'update', baseRevision: 3, author: 'author', reviewer: 'senior',
    draft: {
      id: 'domain', kind: 'domain', title: 'Domain', actor: 'author', updatedAt: '2026-12-10',
      childLimit: 13, templateId: 'domain', templateVersion: '1', graph: { nodes: [], edges: [] }
    }
  }, rules, 'llm', false);
  expect(proposal?.stage).toBe('initiator');
  if (!proposal) throw new Error('Expected proposal');
  const viewed = { viewedProposal: 'p1', currentRevision: 3 };
  expect(acceptMapV2Proposal(proposal, { ...viewed, actor: 'senior', canApply: true })).toEqual({ ok: false, code: 'forbidden' });
  expect(acceptMapV2Proposal(proposal, { ...viewed, actor: 'author', canApply: false })).toEqual({ ok: true, stage: 'reviewer' });
  const submitted = { ...proposal, stage: 'reviewer' as const };
  expect(acceptMapV2Proposal(submitted, { ...viewed, actor: 'senior', canApply: true, currentRevision: 4 })).toEqual({ ok: false, code: 'stale' });
  expect(acceptMapV2Proposal(submitted, { ...viewed, actor: 'senior', canApply: true })).toEqual({ ok: true, stage: 'apply' });
});

it('persists V2 separately and rejects an obsolete revision', () => {
  const root = mkdtempSync(join(tmpdir(), 'docdd-maps-v2-'));
  try {
    const files = mapV2Files(root);
    const draft = {
      id: 'domain', title: 'Domain', kind: 'domain' as const,
      templateId: 'domain', templateVersion: '1', childLimit: 13,
      actor: 'architect', updatedAt: '2026-12-10', graph: { nodes: [], edges: [] }
    };
    expect(files.read('domain')).toBeNull();
    expect(files.save(draft, null)?.revision).toBe(1);
    expect(files.save({ ...draft, title: 'Stale' }, null)).toBeNull();
    expect(files.save({ ...draft, title: 'Next' }, 1)?.revision).toBe(2);
    expect(files.read('domain')?.title).toBe('Next');
    expect(() => files.read('../domain')).toThrow();
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

it('keeps external branch summaries and original edge details in a slice', () => {
  const graph: MapV2Graph = {
    nodes: [
      { id: 'a', type: 'group', title: 'A' },
      { id: 'a1', type: 'item', title: 'A1', parent: 'a' },
      { id: 'b', type: 'group', title: 'B' },
      { id: 'b1', type: 'item', title: 'B1', parent: 'b' }
    ],
    edges: [{ id: 'r', from: 'a1', to: 'b1', type: 'uses', description: 'Boundary link' }]
  };
  expect(readMapV2Slice(graph, 'a')).toMatchObject({
    nodes: [{ id: 'a1' }], outside: [{ id: 'b', expandable: true, childCount: 1 }],
    endpointTitles: { a1: 'A1', b1: 'B1' },
    edges: [{ from: 'a1', to: 'b', members: [{ id: 'r', description: 'Boundary link' }] }]
  });
  expect(readMapV2Slice(graph, 'unknown')).toBeNull();
});

it('requires explicit LLM review and senior acceptance for shared layout', () => {
  expect(initialReviewStage({ operation: 'update', origin: 'human', canApplyDirectly: true })).toBe('apply');
  expect(initialReviewStage({ operation: 'delete', origin: 'human', canApplyDirectly: false })).toBe('reviewer');
  expect(initialReviewStage({ operation: 'create', origin: 'llm', canApplyDirectly: true })).toBe('initiator');
  expect(afterInitiatorReview(true, 'create')).toBe('apply');
  expect(afterInitiatorReview(true, 'publish-layout')).toBe('reviewer');
});

it('allows 13 direct children and diagnoses 14 according to the operation', () => {
  const nodes = Array.from({ length: 14 }, (_, index) => ({ id: String(index), type: 'item', title: String(index) }));
  expect(lintMapV2({ nodes: nodes.slice(0, 13), edges: [] }, rules, 'create').filter(issue => issue.code === 'child_limit')).toEqual([]);
  expect(lintMapV2({ nodes, edges: [] }, rules, 'create')).toContainEqual(expect.objectContaining({ code: 'child_limit', severity: 'error' }));
  expect(lintMapV2({ nodes, edges: [] }, rules, 'update')).toContainEqual(expect.objectContaining({ code: 'child_limit', severity: 'warning' }));
});

it('reports independent structural findings in one pass', () => {
  const graph: MapV2Graph = {
    nodes: [{ id: 'a', title: 'A', type: 'unknown', parent: 'a' }],
    edges: [{ id: 'r', type: 'uses', from: 'a', to: 'missing' }]
  };
  expect(lintMapV2(graph, rules, 'update').map(issue => issue.code)).toEqual(['node_type', 'parent_cycle', 'missing_endpoint']);
});
