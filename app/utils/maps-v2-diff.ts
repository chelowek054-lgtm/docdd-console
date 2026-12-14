import type { MapV2Graph } from '~~/server/lib/maps-v2/domain/graph';

type Change = 'added' | 'removed' | 'changed';

function changes<T extends { id: string }>(before: readonly T[], after: readonly T[], fields: (item: T) => unknown[]) {
  const left = new Map(before.map(item => [item.id, item]));
  const right = new Map(after.map(item => [item.id, item]));
  const result = new Map<string, Change>();
  for (const [id, item] of left) {
    const next = right.get(id);
    if (!next) result.set(id, 'removed');
    else if (JSON.stringify(fields(item)) !== JSON.stringify(fields(next))) result.set(id, 'changed');
  }
  for (const id of right.keys()) if (!left.has(id)) result.set(id, 'added');
  return result;
}

export function mapsV2Diff(before: MapV2Graph | undefined, after: MapV2Graph) {
  return {
    nodes: changes(before?.nodes ?? [], after.nodes, node => [node.title, node.parent, node.type, node.description, node.values, node.observations, node.studies]),
    edges: changes(before?.edges ?? [], after.edges, edge => [edge.from, edge.to, edge.type, edge.description, edge.values, edge.observations, edge.studies])
  };
}

export const MAP_V2_CHANGE_LABEL = { added: 'Добавлено', removed: 'Удалено', changed: 'Изменено' } as const;
