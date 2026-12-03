import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { branchName } from '../server/lib/branch';
import { buildIndex } from '../server/lib/indexer';
import { changesIn, currentBranch, ensureWorktree, isClean, worktreeRoot } from '../server/utils/git';
import { accept, workState } from '../server/utils/work-service';
import { forgetSession, rememberSession, sessionOf } from '../server/utils/sessions';

/**
 * Выполнение задачи на настоящем репозитории: ветка, дифф, слияние перемоткой.
 * Здесь проверяется главный предохранитель — дифф с изменениями записей
 * процесса не сливается (docs/adr/0009-work-through-console.md).
 */

const LF = String.fromCharCode(10);
let root = '';

function run(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
}

function record(id: string, type: string, title: string, extra = ''): string {
  return [
    '---',
    `id: ${id}`,
    `type: ${type}`,
    `title: ${title}`,
    `status: ${type === 'task' ? 'ready' : 'approved'}`,
    'created: 2026-08-01',
    'updated: 2026-08-01',
    extra,
    '---',
    '',
    `# ${title}`,
    '',
    'Текст записи.',
    '',
    '## Журнал',
    '',
    '- 2026-08-01 · заведена · architect',
    ''
  ].filter((line) => line !== '').join(LF);
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'docdd-work-'));
  mkdirSync(join(root, 'docs', 'development', 'tasks'), { recursive: true });
  mkdirSync(join(root, 'docs', 'development', 'requirements'), { recursive: true });
  mkdirSync(join(root, 'src'), { recursive: true });

  writeFileSync(join(root, 'docs', 'development', 'project.yaml'), [
    'contract: docdd.workspace/1',
    'project:',
    '  id: demo',
    '  name: Demo',
    'paths:',
    '  requirements: requirements',
    '  tasks: tasks',
    ''
  ].join(LF), 'utf8');

  writeFileSync(
    join(root, 'docs', 'development', 'requirements', 'R-0001-a.md'),
    record('R-0001', 'requirement', 'Первое требование'),
    'utf8'
  );
  writeFileSync(
    join(root, 'docs', 'development', 'tasks', 'T-0001-a.md'),
    record('T-0001', 'task', 'Первая задача', `links:${LF}  implements: [R-0001]`),
    'utf8'
  );
  writeFileSync(join(root, 'src', 'main.ts'), 'export const value = 1;' + LF, 'utf8');
  writeFileSync(join(root, '.gitignore'), '.docdd/' + LF, 'utf8');

  run(root, ['init', '-b', 'main']);
  run(root, ['config', 'user.email', 'test@example.com']);
  run(root, ['config', 'user.name', 'Тест']);
  run(root, ['add', '-A']);
  run(root, ['commit', '-m', 'начало']);
});

afterAll(() => {
  try {
    rmSync(root, { recursive: true, force: true });
  } catch {
    // Windows иногда держит файлы рабочего дерева — прибирать не обязательно.
  }
});

describe('работа над задачей', () => {
  it('заводит ветку задачи и отдельное дерево, не трогая рабочий каталог', async () => {
    const base = await currentBranch(root);
    expect(base).toBe('main');

    const branch = branchName('T-0001', 'Первая задача');
    const created = await ensureWorktree(root, branch, '.docdd/worktrees/T-0001', base as string);
    expect(created.ok, created.stderr).toBe(true);

    // Ваш каталог остался чистым: работа идёт в стороне.
    expect(await isClean(root)).toBe(true);
  }, 60_000);

  it('видит изменения модели, включая новые файлы', async () => {
    const tree = worktreeRoot(root, 'T-0001');
    writeFileSync(join(tree, 'src', 'main.ts'), 'export const value = 2;' + LF, 'utf8');
    writeFileSync(join(tree, 'src', 'added.ts'), 'export const added = true;' + LF, 'utf8');

    const changes = await changesIn(tree);
    expect(changes.files).toContain('src/main.ts');
    expect(changes.files).toContain('src/added.ts');
    expect(changes.diff).toContain('value = 2');
  }, 60_000);

  it('отклоняет повторный запуск из обычного каталога вместо рабочего дерева', async () => {
    const relative = '.docdd/worktrees/T-0998';
    mkdirSync(join(root, relative), { recursive: true });
    const result = await ensureWorktree(root, branchName('T-0998', 'Другой каталог'), relative, 'main');
    expect(result.ok).toBe(false);
    expect(await currentBranch(root)).toBe('main');
  });

  it('принимает дифф: коммит в ветку и слияние перемоткой', async () => {
    const { index } = buildIndex(root);
    const task = index.records.find((item) => item.id === 'T-0001');
    expect(task).toBeDefined();

    const outcome = await accept(root, task!, 'architect');
    expect(outcome.ok, outcome.ok ? '' : `${outcome.code}: ${outcome.message}`).toBe(true);

    // Изменение доехало до вашей ветки.
    const merged = run(root, ['show', 'HEAD:src/main.ts']);
    expect(merged).toContain('value = 2');
    expect(run(root, ['log', '--oneline', '-1'])).toContain('T-0001');
  }, 120_000);

  it('дифф с записями процесса не сливается: подтверждение остаётся за человеком', async () => {
    const tree = worktreeRoot(root, 'T-0001');
    // Модель «подтверждает» себе требование — ровно то, что нельзя.
    writeFileSync(
      join(tree, 'docs', 'development', 'requirements', 'R-0001-a.md'),
      record('R-0001', 'requirement', 'Первое требование').replace('status: approved', 'status: draft'),
      'utf8'
    );

    const { index } = buildIndex(root);
    const task = index.records.find((item) => item.id === 'T-0001');
    const state = await workState(root, task!, '');
    expect(state.forbidden).toContain('docs/development/requirements/R-0001-a.md');

    const outcome = await accept(root, task!, 'architect');
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.code).toBe('process_records_touched');
  }, 120_000);

  it('модель с полным доступом коммитит сама — дифф всё равно виден и принимается', async () => {
    // Задача решает не задачей T-0001 (в её ветке уже есть история из
    // предыдущих тестов) — заводим отдельную, T-0004.
    writeFileSync(
      join(root, 'docs', 'development', 'tasks', 'T-0004-b.md'),
      record('T-0004', 'task', 'Четвёртая задача', `links:${LF}  implements: [R-0001]`),
      'utf8'
    );
    run(root, ['add', '-A']);
    run(root, ['commit', '-m', 'заведена T-0004']);

    const base = await currentBranch(root);
    const branch = branchName('T-0004', 'Четвёртая задача');
    expect((await ensureWorktree(root, branch, '.docdd/worktrees/T-0004', base as string)).ok).toBe(true);

    const tree = worktreeRoot(root, 'T-0004');
    // Доступ `full` даёт модели Bash — она вправе закоммитить сама, не
    // дожидаясь `accept()` (docs/adr/0008-llm-through-claude-code.md).
    writeFileSync(join(tree, 'src', 'added-t0004.ts'), 'export const four = 4;' + LF, 'utf8');
    run(tree, ['add', '-A']);
    run(tree, ['commit', '-m', 'T-0004: модель закоммитила сама']);
    expect(await isClean(tree)).toBe(true);

    const { index } = buildIndex(root);
    const task = index.records.find((item) => item.id === 'T-0004');
    const state = await workState(root, task!, '');
    // Рабочее дерево чистое, но дифф с базой — не пустой: коммит виден.
    expect(state.files).toContain('src/added-t0004.ts');

    const outcome = await accept(root, task!, 'architect');
    expect(outcome.ok, outcome.ok ? '' : `${outcome.code}: ${outcome.message}`).toBe(true);

    const merged = run(root, ['show', 'HEAD:src/added-t0004.ts']);
    expect(merged).toContain('four = 4');
  }, 120_000);
});

describe('память о разговоре', () => {
  it('запомненная сессия достаётся по задаче, а забытая — нет', () => {
    rememberSession(root, 'T-0001', 'sess-7');
    expect(sessionOf(root, 'T-0001')).toBe('sess-7');

    forgetSession(root, 'T-0001');
    expect(sessionOf(root, 'T-0001')).toBeUndefined();
  });

  it('память расходная: без файла заход просто начинается заново', () => {
    rememberSession(root, 'T-0002', 'sess-8');
    rmSync(join(root, '.docdd', 'sessions.json'), { force: true });
    expect(sessionOf(root, 'T-0002')).toBeUndefined();
  });

  it('испорченная память не роняет запрос', () => {
    writeFileSync(join(root, '.docdd', 'sessions.json'), 'не json', 'utf8');
    expect(sessionOf(root, 'T-0001')).toBeUndefined();
  });
});

describe('осиротевшая запись о рабочем дереве', () => {
  it('удалённый каталог не мешает завести дерево заново', async () => {
    const base = await currentBranch(root);
    const branch = branchName('T-0002', 'Вторая задача');
    const relative = '.docdd/worktrees/T-0002';

    expect((await ensureWorktree(root, branch, relative, base as string)).ok).toBe(true);

    // Так бывает, когда `.docdd` убрали руками: каталога нет, а git помнит.
    rmSync(join(root, '.docdd', 'worktrees', 'T-0002'), { recursive: true, force: true });

    const again = await ensureWorktree(root, branch, relative, base as string);
    expect(again.ok, again.stderr).toBe(true);
    expect(existsSync(worktreeRoot(root, 'T-0002'))).toBe(true);
  }, 60_000);
});

describe('обновление базы рабочего дерева', () => {
  it('сохраняет незакоммиченные правки и останавливает запуск после сдвига базы', async () => {
    const relative = '.docdd/worktrees/T-0999';
    const branch = branchName('T-0999', 'Проверка базы');
    expect((await ensureWorktree(root, branch, relative, 'main')).ok).toBe(true);
    const tree = join(root, relative);
    writeFileSync(join(tree, 'src', 'main.ts'), 'export const draft = 1;' + LF, 'utf8');
    const before = run(tree, ['status', '--porcelain']);
    run(root, ['commit', '--allow-empty', '-m', 'Новая база']);
    const stale = await ensureWorktree(root, branch, relative, 'main');
    expect(stale.ok).toBe(false);
    expect(run(tree, ['status', '--porcelain'])).toBe(before);
    expect(await currentBranch(tree)).toBe(branch);
  });
});
