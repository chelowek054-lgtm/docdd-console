import { readFileSync } from 'node:fs';

import { applyJournalNote } from '../lib/actions';
import { branchName, commitMessage, worktreePath } from '../lib/branch';
import { parseMapRecord } from '../lib/maps';
import { normalizeRoot } from '../lib/paths';
import { taskPrompt, type TaskContext } from '../lib/prompt'; import { packExtra } from './context-service';
import type { IndexRecord, ProjectIndex } from '../lib/types';
import { withoutJournal } from '../lib/write';
import { readWorkspace } from '../lib/workspace';
import {
  changesIn,
  commitAll,
  currentBranch,
  ensureWorktree,
  hasWorktree,
  isClean,
  isRepository,
  listWorkBranches,
  mergeFastForward,
  worktreeRoot,
  type WorkChanges
} from './git';
import { askRouted } from './llm-gateway';
import type { Access } from './llm';
import type { ModelEvent } from '../lib/stream-events';
import { buildProjectMap } from './map-service';
import { domainText } from '../lib/domain-map';
import { journalNow, openRecord, saveRecord } from './record-write';
import { forgetSession, rememberSession, sessionOf } from './sessions';
import { withBuiltin } from '../lib/builtin';
import { referenceIndexText } from './reference-service';
import { connectedPractices } from './shared-service';
import { authorFromSignature } from '../lib/auth';

/**
 * Выполнение задачи через клиент (docs/09-execution.md). Приложение заводит
 * ветку, показывает дифф и сливает перемоткой — принимает человек.
 */

/** Записи процесса модели недоступны: их правит приложение, а не она. */
const PROCESS_DIR = 'docs/development/';

export interface WorkState {
  branch: string;
  worktree: string;
  /** Ветка заведена и дерево на месте. */
  started: boolean;
  files: string[];
  diff: string;
  /** Сколько заходов уже было — считается по журналу записи. */
  round: number;
  /** Изменения, которые трогают записи процесса: с ними слияние отклоняется. */
  forbidden: string[];
}

export async function workState(root: string, record: IndexRecord, body: string): Promise<WorkState> {
  const branch = branchName(record.id, record.title);
  const relative = worktreePath(record.id);
  const started = await hasWorktree(root, record.id);

  // Диффу нужна точка отсчёта, от которой ветка задачи разошлась: без нее
  // не отличить наработку, которую модель закоммитила сама, от пустой
  // рабочей папки (changesIn).
  const base = started ? await currentBranch(root) : null;
  const changes: WorkChanges = started
    ? await changesIn(worktreeRoot(root, record.id), base)
    : { files: [], diff: '' };

  return {
    branch,
    worktree: relative,
    started,
    files: changes.files,
    diff: changes.diff,
    round: roundsIn(body),
    forbidden: changes.files.filter((path) => path.startsWith(PROCESS_DIR))
  };
}

/** Каждый заход оставляет строку в журнале — по ним и считаем круги. */
function roundsIn(body: string): number {
  return (body.match(/·\s*отдана (?:модели|агенту[^·]*?)\s*·/g) ?? []).length;
}

export type WorkOutcome =
  | { ok: true; state: WorkState; answer?: string; note?: string }
  | { ok: false; code: string; message: string; detail?: string };

/**
 * Отдать задачу модели. Ветка и дерево заводятся при первом заходе, при
 * повторном используются те же: доработка идёт там же, где работа.
 */
export async function handover(
  root: string,
  index: ProjectIndex,
  record: IndexRecord,
  options: {
    actor: string;
    rework: string;
    template: string;
    access?: 'edits';
    signal?: AbortSignal;
    /** Ход работы модели: уходит на экран лентой. */
    onEvent?: (event: ModelEvent) => void;
    /** Запуск агентом роли (R-0100): свой промпт поверх контекста задачи, своя модель и доступ. */
    agent?: { wrap: (prompt: string) => string; model?: string; access: Access; journal?: string };
  }
): Promise<WorkOutcome> {
  const normalized = normalizeRoot(root);

  if (!await isRepository(normalized)) {
    return { ok: false, code: 'not_a_repository', message: 'Проект не под git: ветку задачи заводить негде' };
  }
  const base = await currentBranch(normalized);
  if (!base) {
    return { ok: false, code: 'detached_head', message: 'Проект не на ветке: непонятно, откуда заводить ветку задачи и куда сливать' };
  }

  const branch = branchName(record.id, record.title);
  const relative = worktreePath(record.id);
  const created = await ensureWorktree(normalized, branch, relative, base);
  if (!created.ok) {
    return { ok: false, code: 'worktree_failed', message: 'Не удалось завести рабочее дерево задачи', detail: created.stderr.trim() };
  }

  const context = await openRecord(normalized, record.id);
  const before = context ? context.original : '';
  const context_ = taskPrompt(
    options.template,
    taskContext(normalized, index, record, before, options.rework, roundsIn(before) + 1)
  );
  const prompt = options.agent ? options.agent.wrap(context_) : context_;

  // Модель работает в дереве задачи, а не в вашем каталоге. Повторный заход
  // продолжает прошлый разговор: разбор кодовой базы не идёт заново.
  const resume = sessionOf(normalized, record.id);
  const answer = await askRouted('task', { projectId: normalized, user: options.actor ?? 'local', taskId: record.id, ...(options.agent?.model ? { model: options.agent.model } : {}) }, prompt, {
    cwd: worktreeRoot(normalized, record.id),
    // Права профиля могут сузить доступ. Запуск задач пока ограничен правкой.
    // Команды проверки будут запускаться отдельно в изолированной среде.
    access: options.agent?.access === 'full' ? 'edits' : options.agent?.access ?? 'edits',
    scopeWorkspace: true,
    ...(resume ? { resume } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.onEvent ? { onEvent: options.onEvent } : {})
  });
  if (!answer.ok) {
    return { ok: false, code: `llm_${answer.failure.code}`, message: answer.failure.message, ...(answer.failure.detail ? { detail: answer.failure.detail } : {}) };
  }

  if (answer.sessionId) rememberSession(normalized, record.id, answer.sessionId);

  const note = await journal(normalized, record.id, options.agent?.journal ?? 'отдана модели', options.actor);
  return { ok: true, state: await workState(normalized, record, readBody(normalized, record)), answer: answer.answer, ...(note ? { note } : {}) };
}

/**
 * Принять дифф: коммит в ветку задачи и слияние перемоткой. Отказ, если модель
 * тронула записи процесса или если `main` ушёл вперёд.
 */
export async function accept(root: string, record: IndexRecord, actor: string): Promise<WorkOutcome> {
  const normalized = normalizeRoot(root);
  const state = await workState(normalized, record, readBody(normalized, record));

  if (!state.started) {
    return { ok: false, code: 'work_not_started', message: 'Задача модели не отдавалась: принимать нечего' };
  }
  if (state.forbidden.length > 0) {
    return {
      ok: false,
      code: 'process_records_touched',
      message: 'В диффе есть изменения записей процесса — слияние отклонено',
      detail: state.forbidden.join(', ')
    };
  }
  if (state.files.length === 0) {
    return { ok: false, code: 'nothing_to_accept', message: 'Модель ничего не изменила: принимать нечего' };
  }
  if (!await isClean(normalized)) {
    return {
      ok: false,
      code: 'workspace_dirty',
      message: 'В рабочем каталоге проекта есть незакоммиченные правки. Разберитесь с ними: слияние перемоткой их затрёт'
    };
  }

  const committed = await commitAll(
    worktreeRoot(normalized, record.id),
    commitMessage(record.id, record.title, state.round),
    authorFromSignature(actor)
  );
  if (!committed.ok) {
    return { ok: false, code: 'commit_failed', message: 'Не удалось закоммитить изменения задачи', detail: committed.stderr.trim() };
  }

  const merged = await mergeFastForward(normalized, state.branch);
  if (!merged.ok) {
    return {
      ok: false,
      code: 'merge_not_fast_forward',
      message: 'Перемоткой не сливается: ветка проекта ушла вперёд. Разберите расхождение сами — вслепую приложение этого не делает',
      detail: merged.stderr.trim()
    };
  }

  // Работа кончилась — продолжать нечего: следующая задача начнётся своим
  // разговором, а не подхватит чужой.
  forgetSession(normalized, record.id);

  const note = await journal(normalized, record.id, 'дифф принят, слито', actor);
  return { ok: true, state: await workState(normalized, record, readBody(normalized, record)), ...(note ? { note } : {}) };
}

export async function reject(root: string, record: IndexRecord, actor: string): Promise<WorkOutcome> {
  const normalized = normalizeRoot(root);
  // Отклонили — значит заход не годится целиком, включая его разговор.
  forgetSession(normalized, record.id);

  const note = await journal(normalized, record.id, 'дифф отклонён', actor);
  return { ok: true, state: await workState(normalized, record, readBody(normalized, record)), ...(note ? { note } : {}) };
}

/** Ветки задач, которые остались после закрытия: их видно в нарушениях. */
export async function orphanBranches(root: string, index: ProjectIndex): Promise<string[]> {
  const branches = await listWorkBranches(root);
  const closed = new Set(
    index.records
      .filter((record) => record.status === 'done' || record.status === 'dropped')
      .map((record) => branchName(record.id, record.title))
  );
  return branches.filter((branch) => closed.has(branch));
}

/**
 * Собрать то, что уйдёт в запрос модели на выполнение задачи. Экспортируется
 * ради проверки на настоящих данных без git и без вызова модели — сборка
 * запроса и запуск работы не обязаны идти одним куском (docs/09-execution.md).
 */
export function taskContext(
  root: string,
  index: ProjectIndex,
  record: IndexRecord,
  body: string,
  rework: string,
  round: number
): TaskContext {
  const linked = (id: string) => {
    const found = index.records.find((item) => item.id === id);
    return {
      id,
      title: found?.title ?? id,
      // Текст записи целиком: подтверждённое кладётся как есть, без пересказа.
      body: found ? withoutJournal(readRecord(root, found.path)) : ''
    };
  };

  const mapId = (record.links.affects ?? [])[0];

  // Общие практики — то, что подключено в sources.shared этого проекта
  // (docs/11-shared-sources.md): без них модель писала бы код, не зная про
  // решения вроде «FastAPI + чистая архитектура», принятые для всего стека.
  let shared: ReturnType<typeof connectedPractices> = [];
  try {
    shared = connectedPractices(withBuiltin(readWorkspace(root).manifest.sources?.shared ?? []));
  } catch {
    // Манифест не прочитался — задача всё равно должна собираться, просто без практик.
  }

  return {
    id: record.id,
    title: record.title,
    body: withoutJournal(body),
    requirements: (record.links.implements ?? []).map(linked),
    documents: [...(record.links.documents ?? []), ...(record.links.refines ?? [])].map(linked),
    map: mapId ? mapChange(root, index, mapId) : '',
    // Сжатая карта: где что лежит — вместо обхода всех файлов проекта.
    modules: [] as ReturnType<typeof buildProjectMap>['codemap']['modules'], pack: packExtra(root, record.id, 'task'), /* карта кода едет куском пакета */
    // Что уже есть (docs/13-reference.md): индекс целиком, справки задачи — текстом.
    referenceIndex: referenceIndexText(root),
    reused: (record.links.reuses ?? []).map(linked),
    practices: shared,
    domain: domainOf(root),
    rework,
    round
  };
}

/** Доменная карта текстом: не собралась — задача всё равно идёт, просто без неё. */
function domainOf(root: string): string {
  try {
    return domainText(buildProjectMap(root).domain);
  } catch {
    return '';
  }
}

/** Что именно меняет карта: структуры, а не пересказ записи. */
function mapChange(root: string, index: ProjectIndex, id: string): string {
  const record = index.records.find((item) => item.id === id);
  if (!record) return '';
  const parsed = parseMapRecord(readRecord(root, record.path));
  return parsed.present.length === 0 ? '' : JSON.stringify(parsed.change, null, 2);
}

function readRecord(root: string, path: string): string {
  try {
    return readFileSync(`${normalizeRoot(root)}/${path}`, 'utf8');
  } catch {
    return '';
  }
}

function readBody(root: string, record: IndexRecord): string {
  return readRecord(root, record.path);
}

async function journal(root: string, id: string, action: string, actor: string): Promise<string | undefined> {
  const context = await openRecord(root, id);
  if (!context) return undefined;
  const outcome = applyJournalNote(context.original, { action, actor, today: journalNow(root) });
  const saved = saveRecord(context, outcome, root);
  return saved.ok ? outcome.journal : undefined;
}
