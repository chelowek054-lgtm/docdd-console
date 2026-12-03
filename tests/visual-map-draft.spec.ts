import { expect, it } from 'vitest';
import { visualMapDraft, type EditableMapTemplate } from '../app/utils/visual-map-draft';
import { parseMapRecord } from '../server/lib/maps';
import { domainEditorGraph } from '../app/utils/domain-graph';

it.each<[EditableMapTemplate, string, string]>([
  ['strategic', 'functional', 'uses'],
  ['domain', 'domain', 'owns'],
  ['sysdesign', 'sysdesign', 'depends']
])('emits valid %s node and edge patches', (template, structure, type) => {
  const kind = template === 'domain' ? 'context' : template === 'sysdesign' ? 'container' : 'capability';
  const draft = visualMapDraft(template,
    [{ id: 'group', title: 'Group', summary: 'Responsibilities', kind },
      { id: 'first', title: 'First', summary: 'Handles requests', parent: 'group', kind }],
    [{ from: 'group', to: 'first', type, summary: 'Operation' }],
    ['old'],
    [{ from: 'first', to: 'old', type }]
  );
  const parsed = parseMapRecord(draft);
  expect(parsed.present).toEqual([structure]);
  expect(parsed.problems).toEqual([]);
  expect(draft).toContain('"parent": "group"');
  expect(draft).toContain(template === 'sysdesign' ? '"reference": "Responsibilities"' : '"summary": "Responsibilities"');
});

it('opens legacy domain groups and preserves aggregate metadata in edits', () => {
  const domain = {
    contexts: [{ id: 'bite', title: 'Модель клёва' }],
    aggregates: [{ id: 'hour', context: 'bite', title: 'Балл часа', invariants: ['Один балл на час'], declaredBy: 'M-0042' }],
    relations: []
  };
  const { nodes } = domainEditorGraph(domain);
  expect(nodes.map(({ id, parent }) => [id, parent])).toEqual([
    ['context:bite', undefined], ['aggregate:hour', 'context:bite']
  ]);
  const aggregate = nodes.find(({ id }) => id === 'aggregate:hour')!;
  const draft = visualMapDraft('domain', [{ ...aggregate, title: 'Новый балл' }], [], [], [], domain);
  expect(parseMapRecord(draft).problems).toEqual([]);
  expect(draft).toContain('"aggregates"');
  expect(draft).toContain('"context": "bite"');
  expect(draft).toContain('Один балл на час');
  expect(draft).not.toMatch(/aggregate:hour|declaredBy/);
});
