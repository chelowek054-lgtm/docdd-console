export const MAP_LEVEL_LIMIT = 13;

interface ViewNode {
  id: string;
  parent?: string | undefined;
  title?: string | undefined;
}

/** Split oversized sibling lists in the view while preserving the original graph. */
export function boundedMapLevels<T extends ViewNode>(source: readonly T[], group: (id: string, title: string, parent: string | undefined) => T): T[] {
  const ids = new Set(source.map(node => node.id));
  const siblings = new Map<string | undefined, T[]>();
  const parents = new Map<string, string>();
  const extra: T[] = [];
  for (const node of source) {
    const parent = node.parent && ids.has(node.parent) ? node.parent : undefined;
    const list = siblings.get(parent) ?? [];
    list.push(node);
    siblings.set(parent, list);
  }
  function split(list: T[], parent: string | undefined) {
    if (list.length <= MAP_LEVEL_LIMIT) return;
    const width = Math.ceil(list.length / MAP_LEVEL_LIMIT);
    const count = Math.ceil(list.length / width);
    const size = Math.floor(list.length / count);
    let offset = 0;
    for (let index = 0; index < count; index++) {
      const end = offset + size + Number(index < list.length % count);
      const batch = list.slice(offset, end);
      let id = `__map_group__:${encodeURIComponent(parent ?? '')}:${index + 1}`;
      while (ids.has(id)) id += '_';
      ids.add(id);
      const first = batch[0]!;
      const last = batch[batch.length - 1]!;
      extra.push(group(id, `${first.title ?? first.id} … ${last.title ?? last.id}`, parent));
      for (const node of batch) parents.set(node.id, id);
      split(batch, id);
      offset = end;
    }
  }
  for (const [parent, list] of siblings) split(list.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0), parent);
  return [...source.map(node => parents.has(node.id) ? { ...node, parent: parents.get(node.id)! } : node), ...extra];
}
