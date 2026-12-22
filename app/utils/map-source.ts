/** Прямой адрес всегда важнее настройки проекта. */
export function mapSource(query: Record<string, unknown>) {
  return query.source !== 'legacy' && (query.source === 'v2' || query.map) ? 'v2' : 'legacy';
}

export function startMapQuery(query: Record<string, unknown>, key: string | null | undefined, visibleV2: readonly string[]) {
  if (Object.keys(query).length || !key) return null;
  if (key.startsWith('v2:')) return visibleV2.includes(key.slice(3)) ? { map: key.slice(3) } : null;
  if (key.startsWith('custom:')) return { source: 'legacy', cmap: key.slice(7) };
  if (key === 'base:domain' || key === 'base:sysdesign') return { source: 'legacy', rmap: key.slice(5) };
  if (key === 'base:codemap' || key === 'engine:dataflow' || key === 'engine:userflow') {
    return { source: 'legacy', tab: key.split(':')[1] };
  }
  return null;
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
