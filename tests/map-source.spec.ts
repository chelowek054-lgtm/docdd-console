import { describe, expect, it } from 'vitest';
import { legacyMapTab, mapNavigation, mapSource, startMapQuery } from '../app/utils/map-source';

describe('единый раздел карт', () => {
  it('без настройки открывает базовую стратегическую даже при наличии V2', () => {
    expect(mapSource({})).toBe('legacy');
    expect(legacyMapTab({})).toBe('functional');
    expect(startMapQuery({}, null, ['first'])).toBeNull();
    expect(startMapQuery({}, 'v2:hidden', ['first'])).toBeNull();
  });
  it('различает виды стартовой карты и сохраняет прямые ссылки', () => {
    expect(startMapQuery({}, 'base:domain', [])).toMatchObject({ rmap: 'domain' });
    expect(startMapQuery({}, 'base:codemap', [])).toMatchObject({ tab: 'codemap' });
    expect(startMapQuery({}, 'engine:userflow', [])).toMatchObject({ tab: 'userflow' });
    expect(startMapQuery({}, 'custom:x', ['x'])).toMatchObject({ cmap: 'x' });
    expect(startMapQuery({}, 'v2:x', ['x'])).toEqual({ map: 'x' });
    expect(startMapQuery({ group: 'a' }, 'v2:x', ['x'])).toBeNull();
    expect(startMapQuery({ map: 'x' }, 'base:domain', ['x'])).toBeNull();
  });
  it('различает совпадающие имена и сохраняет адрес недоступной карты', () => {
    expect(mapSource({ cmap: 'same' })).toBe('legacy');
    expect(mapSource({ map: 'same' })).toBe('v2');
    expect(mapSource({ source: 'legacy', tab: 'functional' })).toBe('legacy');
  });
  it('различает ссылки на группы при переходе и возврате', () => {
    expect(mapSource({ source: 'v2', group: 'a' })).toBe('v2');
    expect(mapSource({ map: 'x', group: 'a', revision: '2' })).toBe('v2');
    expect(mapSource({ group: 'a' })).toBe('legacy');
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
