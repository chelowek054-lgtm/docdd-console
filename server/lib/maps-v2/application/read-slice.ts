import type { MapV2Edge, MapV2Graph, MapV2Node } from '../domain/graph';

/** Project a validated graph to one level, keeping boundary links inspectable. */
export function readMapV2Slice(graph: MapV2Graph, group?: string) {
  const byId = new Map(graph.nodes.map(node => [node.id, node]));
  if (group !== undefined && !byId.has(group)) return null;
  const path = (id: string): MapV2Node[] => {
    const result: MapV2Node[] = [];
    const seen = new Set<string>();
    let node = byId.get(id);
    while (node && !seen.has(node.id)) {
      seen.add(node.id);
      result.push(node);
      node = node.parent === undefined ? undefined : byId.get(node.parent);
    }
    return result.reverse();
  };
  const trail = group === undefined ? [] : path(group);
  const childCounts = new Map<string, number>();
  for (const node of graph.nodes) {
    if (node.parent !== undefined) childCounts.set(node.parent, (childCounts.get(node.parent) ?? 0) + 1);
  }
  const nodes = graph.nodes.filter(node => node.parent === group).map(node => {
    const childCount = childCounts.get(node.id) ?? 0;
    return { ...node, childCount, expandable: childCount > 0 };
  });
  const outside = new Map<string, MapV2Node & { expandable: boolean; childCount: number }>();
  const endpointTitles: Record<string, string> = Object.create(null);
  const edges = new Map<string, { from: string; to: string; type: string; members: MapV2Edge[] }>();
  const paths = new Map(graph.nodes.map(node => [node.id, path(node.id)]));
  function endpoint(id: string) {
    const chain = paths.get(id) ?? [];
    const divergence = chain.findIndex((node, index) => node.id !== trail[index]?.id);
    const visible = divergence === -1 ? chain.at(-1) : chain[divergence];
    if (!visible) return undefined;
    return { node: visible, internal: group === undefined || chain.some(node => node.id === group) };
  }
  for (const edge of graph.edges) {
    const a = endpoint(edge.from);
    const b = endpoint(edge.to);
    if (!a || !b || (!a.internal && !b.internal) || a.node.id === b.node.id) continue;
    for (const end of [a, b]) if (!end.internal) {
      const childCount = childCounts.get(end.node.id) ?? 0;
      outside.set(end.node.id, { ...end.node, childCount, expandable: childCount > 0 });
    }
    for (const id of [edge.from, edge.to]) {
      const title = byId.get(id)?.title;
      if (title !== undefined) endpointTitles[id] = title;
    }
    const key = JSON.stringify([a.node.id, b.node.id, edge.type]);
    const line = edges.get(key) ?? { from: a.node.id, to: b.node.id, type: edge.type, members: [] };
    line.members.push(edge);
    edges.set(key, line);
  }
  return { trail, nodes, outside: [...outside.values()], edges: [...edges.values()], endpointTitles };
}
