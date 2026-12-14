import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { destinations, mapV2Files, type MapV2Revision } from '../server/lib/maps-v2';

it('открывает закреплённую версию, не заменяет её текущей и скрывает закрытые цели', () => {
  const root = mkdtempSync(join(tmpdir(), 'views-'));
  try {
    const files = mapV2Files(root);
    const draft: Omit<MapV2Revision, 'revision'> = {
      id: 'domain', kind: 'domain', title: 'Домен', actor: 'test', updatedAt: '', childLimit: 13,
      templateId: 'domain', templateVersion: '1', graph: { nodes: [{ id: 'fish', type: 'aggregate', title: 'Рыба' }], edges: [] }
    };
    const source = files.save(draft, null)!;
    const target = files.save({ ...draft, id: 'feeding', title: 'Питание' }, null)!;
    files.save({ ...target, title: 'Изменено' }, 1);
    const link = { from: { map: 'domain', node: 'fish' }, to: { map: 'feeding', revision: 1 }, label: 'Рацион' };
    const lookup = (active: MapV2Revision) => destinations(active, [link], files.atRevision, () => undefined);
    expect(lookup(source)[0]).toMatchObject({ title: 'Питание', query: { revision: '1' } });
    expect(lookup(target)[0]?.section).toBe('Ссылаются сюда');
    expect(lookup(files.read('feeding')!)).toEqual([]);
    expect(destinations(source, [link], () => null, () => undefined)).toEqual([]);
    files.save({ ...target, deletedAt: '2026-12-15' }, 2);
    expect(lookup(source)).toEqual([]);
    expect(files.atRevision('feeding', 1)).toBeNull();
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
