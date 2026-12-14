import { updateFacts } from '../domain/facts';
import type { MapV2Revision } from '../infrastructure/files';
import { DEFAULT_CHILD_LIMIT, MAP_V2_KINDS, type MapV2Edge, type MapV2Kind, type MapV2Node } from '../domain/graph';

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function node(value: unknown): value is MapV2Node {
  const row = object(value);
  return !!row && typeof row.id === 'string' && typeof row.type === 'string' && typeof row.title === 'string'
    && (row.parent === undefined || typeof row.parent === 'string')
    && (row.description === undefined || typeof row.description === 'string');
}

function edge(value: unknown): value is MapV2Edge {
  const row = object(value);
  return !!row && typeof row.id === 'string' && typeof row.type === 'string'
    && typeof row.from === 'string' && typeof row.to === 'string'
    && (row.description === undefined || typeof row.description === 'string');
}

export function parseMapV2Input(value: unknown) {
  const row = object(value);
  const graph = object(row?.graph);
  if (!row || typeof row.title !== 'string' || !row.title.trim()
    || !MAP_V2_KINDS.some(kind => kind === row.kind)
    || (row.expected !== null && (typeof row.expected !== 'number' || !Number.isSafeInteger(row.expected) || row.expected < 1))
    || (row.childLimit !== undefined && typeof row.childLimit !== 'number')
    || !graph || !Array.isArray(graph.nodes) || !graph.nodes.every(node)
    || !Array.isArray(graph.edges) || !graph.edges.every(edge)) return null;
  return {
    title: row.title.trim(), kind: row.kind as MapV2Kind, expected: row.expected as number | null,
    childLimit: row.childLimit ?? DEFAULT_CHILD_LIMIT,
    graph: { nodes: graph.nodes, edges: graph.edges }
  };
}

export function prepareFacts(current: MapV2Revision, graph: MapV2Revision['graph']) {
  for (const kind of ['nodes', 'edges'] as const) {
    const previous = new Map(current.graph[kind].map(item => [item.id, item] as const));
    for (const item of graph[kind]) {
      const old = previous.get(item.id);
      if (old && !updateFacts(old, item, current.template?.fields ?? [])) return false;
    }
  }
  return true;
}
