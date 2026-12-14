import type { MapV2Revision } from '../infrastructure/files';

export interface MapAddress {
  map: string;
  node?: string;
  edge?: string;
  revision?: number;
}
export interface ViewLink {
  shared?: boolean;
  from: MapAddress;
  label: string;
  to: MapAddress | { record: string };
}
export interface Destination {
  at: string;
  section: 'Другие представления' | 'Ссылаются сюда' | 'Основания';
  label: string;
  title: string;
  query?: Record<string, string>;
  record?: string;
  owner?: { description: string; values: import('../domain/facts').Values; fields: import('../domain/facts').Field[] };
}

export function destinations(
  active: MapV2Revision, links: ViewLink[],
  read: (id: string, revision?: number) => MapV2Revision | null,
  recordTitle: (id: string) => string | undefined
) {
  const result: Destination[] = [];
  function locate(address: MapAddress) {
    if (!address || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(address.map) ||
      (address.node !== undefined && address.edge !== undefined)) return;
    const { map, node, edge, revision } = address;
    if (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 1)) return;
    const saved = read(map, revision);
    if (!saved || saved.deletedAt || (revision && saved.revision !== revision)) return;
    const query: Record<string, string> = { map };
    if (revision) query.revision = String(revision);
    const find = (id: string) => saved.graph.nodes.find(item => item.id === id);
    let at = 'map';
    let title = saved.title;
    if (node !== undefined) {
      const item = find(node);
      if (!item) return;
      if (item.parent) query.group = item.parent;
      query.node = node;
      at = 'node:' + node;
      title += ' · ' + item.title;
    }
    if (edge !== undefined) {
      const item = saved.graph.edges.find(line => line.id === edge);
      if (!item) return;
      const a = find(item.from);
      const b = find(item.to);
      if (!a || !b) return;
      if (a.parent) query.group = a.parent;
      query.edge = edge;
      at = 'edge:' + edge;
      title += ' · ' + a.title + ' → ' + b.title;
    }
    return { at, query, title, here: map === active.id && saved.revision === active.revision };
  }
  for (const link of links) {
    if (!link?.to || typeof link.to !== 'object' || typeof link.label !== 'string' || !link.label.trim()) continue;
    const from = locate(link.from);
    if (!from) continue;
    const label = link.label;
    if ('record' in link.to) {
      if (!from.here || !/^[A-Z]+-\d+$/.test(link.to.record)) continue;
      const title = recordTitle(link.to.record);
      if (title) result.push({ at: from.at, section: 'Основания', label, title, record: link.to.record });
      continue;
    }
    const to = locate(link.to);
    if (!to) continue;
    if (from.here) {
      const owner = link.shared && link.to.node ? read(link.to.map, link.to.revision) : null;
      const id = link.to.node;
      const original = owner?.graph.nodes.find(item => item.id === id);
      result.push({ at: from.at, section: 'Другие представления', label, title: to.title, query: to.query,
        ...(original && { owner: { description: original.description ?? '', values: original.values ?? {}, fields: owner?.template?.fields ?? [] } }) });
    }
    if (to.here) result.push({ at: to.at, section: 'Ссылаются сюда', label, title: from.title, query: from.query });
  }
  return result;
}
