import { describe, expect, it } from 'vitest';
import { legacyMapTab, mapNavigation, mapSource } from '../app/utils/map-source';

describe('единый раздел карт', () => {
  it('предпочитает V2 только при наличии карт', () => {
    expect(mapSource({}, true)).toBe('v2');
    expect(mapSource({}, false)).toBe('legacy');
  });
  it('различает совпадающие имена и сохраняет адрес недоступной карты', () => {
    expect(mapSource({ cmap: 'same' }, true)).toBe('legacy');
    expect(mapSource({ map: 'same' }, false)).toBe('v2');
    expect(mapSource({ source: 'legacy', tab: 'functional' }, true)).toBe('legacy');
  });
  it('различает ссылки на группы при переходе и возврате', () => {
    expect(mapSource({ source: 'v2', group: 'a' }, false)).toBe('v2');
    expect(mapSource({ map: 'x', group: 'a', revision: '2' }, true)).toBe('v2');
    expect(mapSource({ group: 'a' }, true)).toBe('legacy');
    expect(legacyMapTab({ group: 'a' })).toBe('codemap');
    expect(legacyMapTab({ fview: 'all' })).toBe('dataflow');
    expect(legacyMapTab({ tab: 'userflow' })).toBe('userflow');
  });
});

describe('полоса карт', () => {
  const basic = ['Стратегия', 'Домен', 'System Design', 'Код'];
  const others = ['Потоки', 'Пути', 'Питание', 'Код'].map((label, i) => ({
    label, modern: i >= 2, active: i === 3
  }));
  it('показывает все карты вплоть до семи', () => {
    expect(mapNavigation(basic, []).collapsed).toBe(false);
    expect(mapNavigation(basic, others.slice(0, 3)).collapsed).toBe(false);
  });
  it('с восьмой карты сворачивает дополнительные и уточняет формат при совпадении', () => {
    const nav = mapNavigation(basic, others);
    expect(nav.collapsed).toBe(true);
    expect(nav.items.map(item => item.label)).toEqual(['Потоки', 'Пути', 'Питание', 'Код · V2']);
    expect(nav.selected).toBe('Код · V2');
  });
});
