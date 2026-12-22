import { readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { load } from 'js-yaml';

import { dropCache } from '../cache';
import { coerceDates } from '../parse';
import { normalizeRoot, resolveInside } from '../paths';
import { validateProject } from '../schema';
import { DEVELOPMENT_DIR, MANIFEST_FILE } from '../workspace';

export function availableDefault(value: unknown, engines: readonly string[], definitions: readonly { id: string }[],
  readable: (id: string) => boolean): string | null {
  if (typeof value !== 'string') return null;
  if (['base:functional', 'base:domain', 'base:sysdesign', 'base:codemap'].includes(value)) return value;
  if (value.startsWith('engine:') && engines.includes(value.slice(7))) return value;
  if (value.startsWith('custom:') && definitions.some(item => item.id === value.slice(7))) return value;
  if (value.startsWith('v2:') && readable(value.slice(3))) return value;
  return null;
}

// Правим только собственный скаляр. При сложном YAML проверяем результат до записи.
export function editDefault(text: string, value: string | null): string {
  const before = load(text) as Record<string, unknown>;
  if (before.default_map != null && typeof before.default_map !== 'string') {
    throw new Error('Неизвестный формат default_map');
  }
  const line = /^default_map:[^\r\n]*/m;
  const entry = 'default_map: ' + JSON.stringify(value);
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const next = line.test(text) ? text.replace(line, () => entry)
    : text + (text.endsWith('\n') ? '' : newline) + entry + newline;
  if (!isDeepStrictEqual(load(next), { ...before, default_map: value })) {
    throw new Error('Не удалось сохранить остальные поля манифеста');
  }
  return next;
}

export function saveDefault(root: string, value: string | null) {
  const file = resolveInside(normalizeRoot(root), DEVELOPMENT_DIR + '/' + MANIFEST_FILE);
  const text = readFileSync(file, 'utf8');
  const next = editDefault(text, value);
  if (next !== text) {
    if (validateProject(coerceDates(load(next))).length) throw new Error('Настройка нарушает схему проекта');
    writeFileSync(file, next, 'utf8');
    dropCache(root);
  }
}
