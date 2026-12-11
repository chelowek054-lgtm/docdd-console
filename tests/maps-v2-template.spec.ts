import { expect, it } from 'vitest';
import { lintMapV2, mapV2TemplateRules, parseMapV2Template } from '../server/lib/maps-v2';

const template = {
  title: 'Team notation', nodes: [{ id: 'group', title: 'Group', color: '#334455', shape: 'package' }],
  edges: [{ id: 'uses', title: 'Uses', line: 'dashed' }],
  requireNodeDescriptions: true, requireEdgeDescriptions: false
};

it('validates a revision against the selected template requirements', () => {
  const parsed = parseMapV2Template(template);
  expect(parsed).not.toBeNull();
  const graph = { nodes: [{ id: 'one', title: 'One', type: 'group' }], edges: [] };
  expect(lintMapV2(graph, mapV2TemplateRules(parsed!), 'update')).toContainEqual(
    expect.objectContaining({ code: 'node_description', severity: 'error' })
  );
});

it('accepts known SVG shapes and rejects raw markup and duplicate types', () => {
  expect(parseMapV2Template(template)?.nodes[0]?.shape).toBe('package');
  expect(parseMapV2Template({ ...template, nodes: [{ ...template.nodes[0], shape: '<svg />' }] })).toBeNull();
  expect(parseMapV2Template({ ...template, nodes: [...template.nodes, ...template.nodes] })).toBeNull();
});

it('preserves a signed text padding and rejects unsupported offsets', () => {
  const withPadding = (padding: number) => ({ ...template, nodes: [{ ...template.nodes[0], padding }] });
  expect(parseMapV2Template(withPadding(-12))?.nodes[0]?.padding).toBe(-12);
  expect(parseMapV2Template(withPadding(32))?.nodes[0]?.padding).toBe(32);
  expect(parseMapV2Template(withPadding(-13))).toBeNull();
  expect(parseMapV2Template(withPadding(0.5))).toBeNull();
});
