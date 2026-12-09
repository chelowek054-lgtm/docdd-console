import { expect, it } from 'vitest';
import { lintMapV2, type MapV2Graph } from '../server/lib/maps-v2';

const rules = { nodeTypes: ['group', 'item'], edgeTypes: ['uses'] };

it('allows 13 direct children and diagnoses 14 according to the operation', () => {
  const nodes = Array.from({ length: 14 }, (_, index) => ({ id: String(index), type: 'item', title: String(index) }));
  expect(lintMapV2({ nodes: nodes.slice(0, 13), edges: [] }, rules, 'create')).toEqual([]);
  expect(lintMapV2({ nodes, edges: [] }, rules, 'create')).toMatchObject([{ code: 'child_limit', severity: 'error' }]);
  expect(lintMapV2({ nodes, edges: [] }, rules, 'update')).toMatchObject([{ code: 'child_limit', severity: 'warning' }]);
});

it('reports independent structural findings in one pass', () => {
  const graph: MapV2Graph = {
    nodes: [{ id: 'a', title: 'A', type: 'unknown', parent: 'a' }],
    edges: [{ id: 'r', type: 'uses', from: 'a', to: 'missing' }]
  };
  expect(lintMapV2(graph, rules, 'update').map(issue => issue.code)).toEqual(['node_type', 'parent_cycle', 'missing_endpoint']);
});
