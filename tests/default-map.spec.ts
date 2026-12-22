import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

import { readManifest } from '../server/lib/workspace';
import { availableDefault, editDefault, saveDefault } from '../server/lib/default-map';

describe('стартовая карта проекта', () => {
  it('проверяет доступ и присутствие карт', () => {
    const choose = (key: string) => availableDefault(key, ['dataflow'], [{ id: 'notes' }], id => id === 'food');
    for (const key of ['base:sysdesign', 'custom:notes', 'v2:food', 'engine:dataflow']) expect(choose(key)).toBe(key);
    for (const key of ['base:missing', 'custom:removed', 'v2:hidden', 'engine:userflow']) expect(choose(key)).toBeNull();
  });
  it('сохраняет неизвестные поля, комментарии и переводы строк', () => {
    const source = '# header\r\nproject: { id: demo }\r\nextra: 1\r\n';
    const result = editDefault(editDefault(source, 'v2:food'), null);
    expect(result).toBe(source + 'default_map: null\r\n');
    expect(load(result)).toMatchObject({ extra: 1, default_map: null });
    expect(() => editDefault('default_map:\n  nested: true', 'v2:x')).toThrow();
  });
  it('меняет только выбранный проект', () => {
    const dir = mkdtempSync(join(tmpdir(), 'docdd-start-'));
    const file = (id: string) => join(dir, id, 'docs/development/project.yaml');
    const source = 'contract: docdd.workspace/1\nproject: { id: demo, name: Demo }\npaths: { requirements: requirements, tasks: tasks }\n';
    try {
      for (const id of ['one', 'two']) {
        mkdirSync(join(dir, id, 'docs/development'), { recursive: true });
        writeFileSync(file(id), source);
      }
      const root = join(dir, 'one');
      expect(readManifest(root).default_map).toBeUndefined();
      for (const key of ['v2:food-strategic', 'base:domain', 'engine:userflow', 'custom:notes', null]) {
        saveDefault(root, key);
        expect(readManifest(root).default_map).toBe(key);
      }
      expect(readFileSync(file('two'), 'utf8')).toBe(source);
      const invalid = source + 'unknown_key: true\n';
      writeFileSync(file('two'), invalid);
      expect(() => saveDefault(join(dir, 'two'), 'base:domain')).toThrow();
      expect(readFileSync(file('two'), 'utf8')).toBe(invalid);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
