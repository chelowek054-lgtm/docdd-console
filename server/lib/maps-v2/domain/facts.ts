export const fieldTypes = ['текст', 'число', 'диапазон', 'да/нет', 'дата', 'выбор', 'ссылка', 'список ссылок'] as const;
export const scopes = ['узел', 'связь', 'наблюдение', 'модель'] as const;
export const missing = ['неизвестно', 'не применимо', 'не измерялось'] as const;
export interface Field {
  key: string;
  label: string;
  scope: typeof scopes[number];
  type: typeof fieldTypes[number];
  unit: string;
  choices: string;
  required: boolean;
  visible: boolean;
}
export interface Cell { value: string; unit?: string; state?: string }
export type Values = Record<string, Cell>;
export const studyLabels = {
  doi: 'DOI', locator: 'Страница, рисунок или таблица', claim: 'Тезис', relation: 'Роль', species: 'Вид', stage: 'Стадия',
  place: 'Место', control: 'Контроль', sample: 'Выборка', outcome: 'Измеренный исход', unit: 'Единица',
  effect: 'Эффект', limits: 'Ограничения', reviewer: 'Проверил', date: 'Дата проверки', status: 'Проверка тезиса',
  basis: 'Документ или версия модели'
};
export type Study = Partial<Record<keyof typeof studyLabels, string>>;
export interface Facts {
  values?: Values;
  observations?: Values[];
  studies?: Study[];
}
export const roles = ['поддерживает', 'противоречит', 'уточняет', 'даёт контекст'];
export const states = ['гипотеза', 'проверено', 'пересмотреть'];
export const options = (field: Field) => field.choices.split('|').map(value => value.trim()).filter(Boolean);
export function validFields(fields: Field[]) {
  return Array.isArray(fields) && fields.length <= 100 && fields.every(f => f && typeof f.key === 'string'
    && /^[a-z][a-z0-9_-]{0,62}$/.test(f.key) && f.key !== 'constructor' && typeof f.label === 'string' && f.label.trim()
    && scopes.includes(f.scope) && fieldTypes.includes(f.type) && typeof f.required === 'boolean' && typeof f.visible === 'boolean'
    && typeof f.unit === 'string' && typeof f.choices === 'string' && (f.type !== 'выбор' || options(f).length))
    && new Set(fields.map(f => f.key)).size === fields.length;
}
const numeric = (s: string) => /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(s) && Number.isFinite(Number(s));
const date = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const reference = (s: string) => /^[A-Z]+-\d+$/.test(s) || /^https?:\/\/[^\s/]+(?:\/\S*)?$/i.test(s);
function valid(field: Field, cell: Cell) {
  if (cell.state) return !cell.value && missing.some(s => s === cell.state);
  const s = cell.value.trim();
  if (!s) return !field.required;
  if ((cell.unit ?? '') !== field.unit) return false;
  switch (field.type) {
    case 'число': return numeric(s);
    case 'диапазон': {
      const [a, b, ...rest] = s.split('..').map(v => v.trim());
      return !!a && !!b && !rest.length && numeric(a) && numeric(b) && Number(a) <= Number(b);
    }
    case 'да/нет': return ['да', 'нет'].includes(s);
    case 'дата': return date(s);
    case 'выбор': return options(field).includes(s);
    case 'ссылка': return reference(s);
    case 'список ссылок': return s.split(/\s+/).every(reference);
    default: return true;
  }
}
export function factErrors(item: Facts, fields: Field[], scope: 'узел' | 'связь') {
  const errors: string[] = [];
  function check(values: Values, observation: boolean) {
    if (!values || typeof values !== 'object' || Array.isArray(values)) return errors.push('Неверные поля');
    const applicable = fields.filter(f => observation ? f.scope === 'наблюдение' : f.scope === scope || (scope === 'связь' && f.scope === 'модель'));
    for (const [key, cell] of Object.entries(values)) {
      if (!cell || typeof cell.value !== 'string' || (cell.unit !== undefined && typeof cell.unit !== 'string')
        || (cell.state !== undefined && typeof cell.state !== 'string')) { errors.push(key); continue; }
      const field = fields.find(f => f.key === key);
      if (field && (!applicable.includes(field) || !valid(field, cell))) errors.push(field.label + ' · ' + (field.unit || field.type));
      if (field?.scope === 'модель' && cell.value && !(typeof values['basis']?.value === 'string' && values['basis'].value.trim())) errors.push('Укажите основание модели или допущение');
    }
    for (const f of applicable) if (f.required && !Object.hasOwn(values, f.key)) errors.push(f.label + ' обязательно');
  }
  check(item.values === undefined ? {} : item.values, false);
  if (item.observations !== undefined && !Array.isArray(item.observations)) errors.push('Неверные наблюдения');
  else for (const row of item.observations ?? []) check(row, true);
  if (item.studies !== undefined && !Array.isArray(item.studies)) errors.push('Неверные исследования');
  else for (const s of item.studies ?? []) {
    if (!s || typeof s !== 'object' || Object.values(s).some(v => typeof v !== 'string') || !s.claim?.trim() || !s.outcome?.trim()
      || !s.doi || !/^10\.\d{4,9}\/\S+$/i.test(s.doi) || !roles.includes(s.relation ?? '') || !states.includes(s.status ?? '')
      || (s.date && !date(s.date)) || (s.status === 'проверено' && (!s.date || !s.reviewer?.trim() || !s.locator?.trim()))) errors.push('Проверьте DOI, тезис, исход и данные проверки');
  }
  return errors;
}
export function comparison(a: Study, b: Study) {
  if (!a.outcome || a.outcome !== b.outcome) return 'Разные исходы. Сравнивайте описания отдельно.';
  if (!a.unit || a.unit !== b.unit) return 'Единицы различаются или неизвестны. Для пересчёта нужны дополнительные условия.';
  return 'Исход и единицы совпадают. Сверьте вид, стадию и условия.';
}

/** Older clients can omit optional data. Previously saved measurements are immutable. */
export function updateFacts(previous: Facts, next: Facts, fields: Field[]) {
  if (previous.values) next.values = { ...previous.values, ...next.values };
  if (previous.observations) {
    next.observations ??= previous.observations;
    if (!Array.isArray(next.observations) || previous.observations.some((row, i) => {
      const current = next.observations?.[i];
      return !current || Object.keys(row).length !== Object.keys(current).length ||
        Object.entries(row).some(([key, cell]) => current[key]?.value !== cell.value ||
          current[key]?.state !== cell.state || current[key]?.unit !== cell.unit);
    })) return false;
  }
  if (previous.studies && !next.studies) next.studies = structuredClone(previous.studies);
  const modelChanged = fields.filter(f => f.scope === 'модель').some(f =>
    JSON.stringify(previous.values?.[f.key]) !== JSON.stringify(next.values?.[f.key]));
  if (Array.isArray(next.studies)) next.studies.forEach((study, i) => {
    const old = previous.studies?.[i];
    if (study && old && study.status === 'проверено' && (modelChanged || study.basis !== old.basis ||
      study.claim !== old.claim || study.doi !== old.doi || study.locator !== old.locator)) study.status = 'пересмотреть';
  });
  return true;
}
