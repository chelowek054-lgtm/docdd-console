/** Старые ссылки используют group без идентификатора карты. */
export function mapSource(query: Record<string, unknown>, hasV2: boolean) {
  if (query.source === 'legacy') return 'legacy';
  if (query.source === 'v2' || query.map) return 'v2';
  const legacyKeys = ['view', 'group', 'open', 'depth', 'fgroup', 'fkind', 'fview', 'calls',
    'cmap', 'rmap', 'cgroup', 'cdepth', 'copen', 'capmode', 'capview', 'capgroup'];
  return hasV2 && !legacyKeys.some(key => key in query) ? 'v2' : 'legacy';
}

export function legacyMapTab(query: Record<string, unknown>) {
  const tab = query.tab;
  if (tab === 'functional' || tab === 'codemap' || tab === 'dataflow' || tab === 'userflow') return tab;
  if (query.fgroup || query.fkind || query.fview) return 'dataflow';
  if (query.group || query.view) return 'codemap';
  return 'functional';
}

export function mapNavigation<T extends { label: string; active: boolean; modern: boolean }>(
  basic: string[], others: T[]
) {
  const names = new Set(basic);
  for (const item of others) if (!item.modern) names.add(item.label);
  const items = others.map(item => ({
    ...item,
    label: item.modern && names.has(item.label) ? `${item.label} · V2` : item.label
  }));
  return {
    items,
    collapsed: basic.length + items.length > 7,
    selected: items.find(item => item.active)?.label
  };
}
