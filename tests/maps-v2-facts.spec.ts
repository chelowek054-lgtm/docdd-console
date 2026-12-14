import { expect, it } from 'vitest';
import { comparison, factErrors, updateFacts, validFields, type Field, type Facts } from '../server/lib/maps-v2/domain/facts';
import { destinations, type MapV2Revision, type ViewLink } from '../server/lib/maps-v2';

const field: Field = { key: 'oxygen', label: 'Кислород', type: 'число', scope: 'наблюдение', unit: 'мг/л', required: true, visible: true, choices: '' };
it('проверяет область, единицы и все состояния отсутствия значения', () => {
  expect(validFields([field, field])).toBe(false);
  for (const state of ['не измерялось', 'неизвестно', 'не применимо']) {
    expect(factErrors({ observations: [{ oxygen: { state, value: '' } }] }, [field], 'узел')).toEqual([]);
  }
  for (const unit of ['мг/л', '%', '']) {
    expect(factErrors({ observations: [{ oxygen: { value: '0', unit } }] }, [field], 'узел')).toHaveLength(unit === 'мг/л' ? 0 : 1);
  }
  expect(factErrors({ observations: [{}] }, [field], 'узел')).toHaveLength(1);
});

it.each([
  ['число', '0', 'NaN'], ['диапазон', '-1..3', '4..1'], ['да/нет', 'нет', '0'],
  ['дата', '2024-02-29', '2025-02-29'], ['выбор', 'карп', 'щука'],
  ['ссылка', 'D-0018', 'file:///local'], ['список ссылок', 'D-0018 https://example.org', 'D-0018 bad'],
  ['текст', 'пример', '']
] as const)('проверяет тип %s', (type, good, bad) => {
  for (const value of [good, bad]) {
    expect(factErrors({ values: { oxygen: { value } } }, [{ ...field, scope: 'узел', type, choices: 'карп|сом', unit: '' }], 'узел')).toHaveLength(value === good ? 0 : 1);
  }
});
it('сохраняет неизвестные данные и не позволяет перезаписывать наблюдения', () => {
  const prior = { values: { other: { value: 'test' } }, observations: [{ oxygen: { value: '6' } }] };
  const next: Facts = {};
  expect(updateFacts(prior, next, [])).toBe(true);
  expect(next).toEqual(prior);
  expect(updateFacts(prior, { observations: [] }, [])).toBe(false);
  expect(updateFacts(prior, { observations: [{ oxygen: { value: '9' } }] }, [])).toBe(false);
});
it('различает исходы и отправляет изменённый тезис на пересмотр', () => {
  expect(comparison({ outcome: 'улов' }, { outcome: 'движение' })).toContain('Разные исходы');
  expect(comparison({ outcome: 'O₂', unit: '%' }, { outcome: 'O₂', unit: 'мг/л' })).toContain('пересчёта');
  const next = { studies: [{ claim: 'после', status: 'проверено' }] };
  updateFacts({ studies: [{ claim: 'до' }] }, next, []);
  expect(next.studies[0]?.status).toBe('пересмотреть');
});
it('получает определение из карты-владельца только при наличии доступа', () => {
  const source: MapV2Revision = { id: 'domain', title: 'Домен', revision: 1, templateVersion: '1', actor: 'test', updatedAt: '',
    kind: 'domain', templateId: 'domain', childLimit: 13, graph: { nodes: [{ id: 'o2', title: 'O₂', type: 'aggregate', description: 'Общее' }], edges: [] } };
  const active = { ...source, id: 'local' };
  const links: ViewLink[] = [{ from: { map: 'local', node: 'o2' }, to: { map: 'domain', node: 'o2' }, label: 'Открыть', shared: true }];
  const resolve = (allow: boolean) => destinations(active, links, id => id === 'local' ? active : allow ? source : null, () => undefined);
  expect(resolve(true)[0]?.owner?.description).toBe('Общее');
  expect(resolve(false)).toEqual([]);
});
