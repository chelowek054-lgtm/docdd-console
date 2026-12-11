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
