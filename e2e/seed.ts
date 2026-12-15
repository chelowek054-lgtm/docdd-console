import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashPassword } from '../server/lib/auth';
import { mapV2Files } from '../server/lib/maps-v2';
import { readManifest } from '../server/lib/workspace';

const data = process.env.DOCDD_DATA_DIR;
const root = process.env.DOCDD_MAPS_E2E_ROOT;
if (!root || data !== join(root, 'data')) throw new Error('Missing isolated Maps V2 test directory');
const project = join(root, 'project');
const docs = join(project, 'docs', 'development');
mkdirSync(docs, { recursive: true });
mkdirSync(data, { recursive: true });
writeFileSync(join(docs, 'project.yaml'), [
  'contract: docdd.workspace/1', 'project:', '  id: browser-maps', '  name: Browser Maps', 'paths: {}',
  'team:', '  - login: editor', '    roles: [developer]', '  - login: reviewer', '    roles: [architect]'
].join('\n'));
readManifest(project);
writeFileSync(join(data, 'projects.json'), JSON.stringify([
  { id: 'browser-maps', name: 'Browser Maps', root: project, lastOpenedAt: new Date().toISOString() }
]));
writeFileSync(join(data, 'users.json'), JSON.stringify(['editor', 'reviewer'].map(login => ({
  login, name: login, admin: login === 'reviewer', passwordHash: hashPassword('fixture-password')
}))));
const files = mapV2Files(project);
files.saveGrants([{ login: 'editor', create: false, maps: { sample: ['read', 'edit'] } }]);
files.save({
  id: 'sample', kind: 'custom', title: 'Canvas fixture', templateId: 'custom', templateVersion: '1',
  childLimit: 13, actor: 'reviewer', updatedAt: new Date().toISOString(),
  graph: {
    nodes: [{ id: 'alpha', title: 'Alpha', type: 'group' }, { id: 'beta', title: 'Beta', type: 'group' }],
    edges: [{ id: 'link', from: 'alpha', to: 'beta', type: 'relates', description: 'Fixture relationship' }]
  }
}, null);

const example = { kind: 'custom' as const, templateId: 'custom', templateVersion: '1', childLimit: 13,
  actor: 'reviewer', updatedAt: new Date().toISOString() };
files.save({ ...example, id: 'water', title: 'Учебный домен',
  graph: { nodes: [{ id: 'fish', title: 'Рыба', type: 'group' }], edges: [] } }, null);
files.save({ ...example, id: 'trophic', title: 'Учебное питание',
  graph: {
    nodes: [{ id: 'food', title: 'Корм', type: 'group' }, { id: 'consumer', title: 'Потребитель', type: 'group' }],
    edges: [{ id: 'ration', type: 'relates', from: 'food', to: 'consumer', description: 'Входит в рацион' }]
  } }, null);
mkdirSync(join(docs, 'design'), { recursive: true });
writeFileSync(join(docs, 'design', 'D-0016-food.md'), [
  '---', 'id: D-0016', 'type: design', 'title: Учебная пищевая сеть', 'status: approved',
  'created: 2026-12-01', 'updated: 2026-12-01', '---', '', 'Учебный пример. Направление от корма к потребителю.'
].join('\n'));
mkdirSync(join(docs, 'maps-v2', 'links'), { recursive: true });
writeFileSync(join(docs, 'maps-v2', 'links', 'published.json'), JSON.stringify([
  { from: { map: 'water', node: 'fish' }, label: 'Перейти к питанию', to: { map: 'trophic', edge: 'ration' } },
  { from: { map: 'trophic', edge: 'ration' }, label: 'Изучить источник', to: { record: 'D-0016' } },
  { from: { map: 'sample', node: 'alpha' }, label: 'Закрытый переход', to: { map: 'water', node: 'fish' } }
]));
mkdirSync(join(docs, 'maps'), { recursive: true });
writeFileSync(join(docs, 'maps', 'M-0001-code.md'), [
  '---', 'id: M-0001', 'type: map', 'title: Code', 'status: approved',
  'created: 2026-12-15', 'updated: 2026-12-15', '---', '', '```docdd-codemap',
  JSON.stringify({ added: {
    modules: ['cli/run.ts', 'cli/check.ts', 'server/api.ts'].map(id => ({ id, title: id, layer: 'app', summary: id })),
    imports: []
  } }), '```', ''
].join('\n'));
