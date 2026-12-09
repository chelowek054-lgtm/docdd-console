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
  const expandable = new Set(graph.nodes.flatMap(node => node.parent === undefined ? [] : [node.parent]));
  const nodes = graph.nodes.filter(node => node.parent === group).map(node => ({ ...node, expandable: expandable.has(node.id) }));
  const outside = new Map<string, MapV2Node>();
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
    for (const end of [a, b]) if (!end.internal) outside.set(end.node.id, end.node);
    const key = JSON.stringify([a.node.id, b.node.id, edge.type]);
    const line = edges.get(key) ?? { from: a.node.id, to: b.node.id, type: edge.type, members: [] };
    line.members.push(edge);
    edges.set(key, line);
  }
  return { trail, nodes, outside: [...outside.values()], edges: [...edges.values()] };
}
