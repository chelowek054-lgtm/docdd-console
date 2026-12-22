/**
 * Общие типы ядра. Кода здесь нет намеренно: тип записи и код нарушения —
 * часть контракта из docs/02-workspace-contract.md и docs/05-validation.md,
 * и им нужно одно место, а не копия в каждом модуле.
 */

/** Папка формата внутри проекта. Задана контрактом и не настраивается. */
export const DEVELOPMENT_DIR = 'docs/development';

export type RecordType =
  | 'requirement'
  | 'design'
  | 'decision'
  | 'contract'
  | 'task'
  | 'phase'
  | 'verification'
  | 'map'
  | 'reference'
  | 'defect' | 'release';

export const RECORD_TYPES: readonly RecordType[] = [
  'requirement',
  'design',
  'decision',
  'contract',
  'task',
  'phase',
  'verification',
  'map',
  'reference',
  'defect', 'release'
];

/**
 * Статусы, за которыми запись больше не действует: содержание не читается
 * как текущее — либо его заменили (`supersedes` у преемника), либо от него
 * отказались. Пропускается там, где важно только то, что живо сейчас
 * (docs/11-shared-sources.md, docs/05-validation.md).
 */
export const RETIRED_STATUSES = new Set(['dropped', 'superseded', 'rejected', 'legacy']);

/** Ключ раздела из `paths` манифеста. Имена папок в код не зашиваются. */
export type SectionKey =
  | 'requirements'
  | 'design'
  | 'decisions'
  | 'contracts'
  | 'tasks'
  | 'phases'
  | 'tests'
  | 'diagrams'
  | 'maps'
  | 'reference'
  | 'defects' | 'releases';

export type LinkKind =
  | 'implements'
  | 'refines'
  | 'decided_by'
  | 'supersedes'
  | 'depends_on'
  | 'verified_by'
  | 'verifies'
  | 'documents'
  | 'covers'
  | 'affects'
  | 'reuses'
  | 'found_by'
  | 'fixed_by'
  | 'breaks' | 'ships';

export const LINK_KINDS: readonly LinkKind[] = [
  'implements',
  'refines',
  'decided_by',
  'supersedes',
  'depends_on',
  'verified_by',
  'verifies',
  'documents',
  'covers',
  'affects',
  'reuses',
  'found_by',
  'fixed_by',
  'breaks', 'ships'
];

export type Severity = 'error' | 'warning';

export type ViolationCode =
  // разбор и схема
  | 'parse_failed'
  | 'schema_invalid'
  | 'id_mismatch'
  | 'id_duplicate'
  | 'title_mismatch'
  | 'unknown_type'
  // связи
  | 'link_broken'
  | 'link_cycle'
  | 'link_wrong_type'
  | 'superseded_without_successor'
  | 'code_link_missing'
  | 'doc_link_missing'
  // карты
  | 'map_invalid'
  | 'map_lint'
  | 'map_lint_notation'
  | 'map_required_missing'
  | 'module_purpose_missing' | 'module_too_large' | 'folder_too_large'
  | 'quality_unmeasured'
  | 'standard_config_missing'
  | 'standard_coverage_low'
  | 'map_evidence_missing'
  | 'map_evidence_stale'
  | 'map_drift'
  | 'task_maps_unapproved'
  | 'change_missing'
  | 'map_capability_missing'
  | 'capability_ahead'
  | 'capability_behind'
  | 'capability_verification_failed'
  | 'capability_no_owner' | 'task_batch_gap' | 'map_link_broken' | 'block_inputs_not_ready'
  // архитектура (docs/05-validation.md, «Архитектура»)
  | 'arch_entry_bypassed'
  | 'arch_parent_import'
  | 'arch_sibling_import'
  | 'arch_cycle'
  | 'arch_shared_imports_domain'
  | 'arch_kernel_imports_domain'
  | 'arch_layer_up'
  | 'arch_slice_cross'
  | 'arch_promote'
  | 'reference_no_summary'
  | 'reference_stale'
  | 'reference_index_stale'
  | 'task_reuse_unchecked'
  | 'arch_private_import'
  | 'arch_not_independent'
  | 'arch_forbidden'
  // доменная карта и решения архитектора (R-0119, R-0120)
  | 'domain_map_missing' | 'domain_capability_uncovered' | 'domain_module_orphan' | 'domain_relation_unknown'
  | 'domain_language_empty' | 'domain_aggregate_no_invariants' | 'arch_decision_missing'
  | 'rules_conflict'
  // дизайн (docs/16-design-system.md)
  | 'design_block_invalid'
  | 'design_contrast_low'
  | 'design_theme_incomplete'
  | 'design_scale_gap'
  | 'design_i18n_missing'
  | 'design_color_practice'
  | 'design_conflict'
  | 'design_theme_drift'
  | 'design_component_missing'
  | 'design_screen_finding'
  | 'design_story_missing'
  | 'design_contract_drift'
  // выполнение
  | 'work_unreviewed'
  | 'work_branch_orphan'
  // процесс
  | 'task_not_ready_docs'
  | 'task_no_requirement'
  | 'task_done_unverified'
  | 'code_sources_empty_after_feature'
  | 'transition_forbidden'
  | 'requirement_unverified'
  | 'requirement_unimplemented'
  | 'doc_changed_after_task'
  | 'task_stale'
  | 'verification_never_run'
  | 'task_overdue'
  | 'task_requirement_deferred'
  | 'mockup_screen_unknown'
  | 'mockup_off_tokens'
  | 'screen_mockup_missing'
  | 'phase_overdue'
  | 'estimate_exceeded'
  | 'task_no_verification'
  | 'task_expected_missing';

/** Префикс идентификатора по типу записи. Контракт, а не соглашение. */
export const PREFIX_BY_TYPE: Readonly<Record<RecordType, string>> = {
  requirement: 'R',
  design: 'D',
  decision: 'A',
  contract: 'C',
  task: 'T',
  phase: 'P',
  verification: 'V',
  map: 'M',
  reference: 'S',
  defect: 'B', release: 'L'
};

/** Раздел, в котором живёт тип. Имя папки берётся из манифеста, ключ — отсюда. */
export const SECTION_BY_TYPE: Readonly<Record<RecordType, SectionKey>> = {
  requirement: 'requirements',
  design: 'design',
  decision: 'decisions',
  contract: 'contracts',
  task: 'tasks',
  phase: 'phases',
  verification: 'tests',
  map: 'maps',
  reference: 'reference',
  defect: 'defects', release: 'releases'
};

/** Что за изменение вносит задача (docs/02-workspace-contract.md). */
export type ChangeKind = 'feature' | 'fix' | 'rename' | 'format';

export const CHANGE_KINDS: readonly ChangeKind[] = ['feature', 'fix', 'rename', 'format'];

/** Уровень задан контрактом, а не вызывающим кодом: см. таблицы 05-validation.md. */
export const VIOLATION_LEVELS: Readonly<Record<ViolationCode, Severity>> = {
  parse_failed: 'error',
  schema_invalid: 'error',
  id_mismatch: 'error',
  id_duplicate: 'error',
  title_mismatch: 'warning',
  unknown_type: 'warning',
  link_broken: 'error',
  link_cycle: 'error',
  link_wrong_type: 'error',
  superseded_without_successor: 'error',
  code_link_missing: 'warning',
  doc_link_missing: 'warning',
  map_invalid: 'error',
  map_lint: 'error',
  map_lint_notation: 'warning',
  map_required_missing: 'warning',
  module_purpose_missing: 'warning', module_too_large: 'warning', folder_too_large: 'warning',
  quality_unmeasured: 'warning',
  standard_config_missing: 'warning',
  standard_coverage_low: 'warning',
  map_evidence_missing: 'error',
  map_evidence_stale: 'error',
  map_drift: 'error',
  task_maps_unapproved: 'error',
  change_missing: 'warning',
  map_capability_missing: 'warning',
  capability_ahead: 'warning',
  capability_behind: 'warning',
  capability_verification_failed: 'warning',
  capability_no_owner: 'warning', task_batch_gap: 'error', map_link_broken: 'warning', block_inputs_not_ready: 'warning',
  arch_entry_bypassed: 'warning',
  arch_parent_import: 'warning',
  arch_sibling_import: 'warning',
  arch_cycle: 'warning',
  arch_shared_imports_domain: 'warning',
  arch_kernel_imports_domain: 'warning',
  arch_layer_up: 'warning',
  arch_slice_cross: 'warning',
  arch_promote: 'warning',
  reference_no_summary: 'warning',
  reference_stale: 'warning',
  reference_index_stale: 'warning',
  task_reuse_unchecked: 'warning',
  arch_private_import: 'warning',
  domain_map_missing: 'warning', domain_capability_uncovered: 'warning', domain_module_orphan: 'warning', domain_relation_unknown: 'warning',
  domain_language_empty: 'warning', domain_aggregate_no_invariants: 'warning', arch_decision_missing: 'warning',
  arch_not_independent: 'warning',
  arch_forbidden: 'warning',
  rules_conflict: 'warning',
  design_block_invalid: 'warning',
  design_contrast_low: 'warning',
  design_theme_incomplete: 'warning',
  design_scale_gap: 'warning',
  design_i18n_missing: 'warning',
  design_color_practice: 'warning',
  design_conflict: 'warning',
  design_theme_drift: 'warning',
  design_component_missing: 'warning',
  design_screen_finding: 'warning',
  design_story_missing: 'warning',
  design_contract_drift: 'warning',
  work_unreviewed: 'warning',
  work_branch_orphan: 'warning',
  task_not_ready_docs: 'error',
  task_no_requirement: 'error',
  task_done_unverified: 'error',
  code_sources_empty_after_feature: 'warning',
  transition_forbidden: 'error',
  requirement_unverified: 'warning',
  requirement_unimplemented: 'warning',
  doc_changed_after_task: 'warning',
  task_stale: 'warning',
  verification_never_run: 'warning',
  task_overdue: 'warning',
  task_requirement_deferred: 'error',
  mockup_screen_unknown: 'warning',
  mockup_off_tokens: 'warning',
  screen_mockup_missing: 'warning',
  phase_overdue: 'warning',
  estimate_exceeded: 'warning',
  task_no_verification: 'warning',
  task_expected_missing: 'warning'
};

export interface Violation {
  code: ViolationCode;
  level: Severity;
  /** Идентификатор записи; null, если файл не разобрался и идентификатора нет. */
  id: string | null;
  /** Путь к файлу относительно корня проекта: без него нарушение нечем открыть. */
  path: string;
  /** Объяснение по-русски: что не так и что сделать. */
  message: string;
}

/** Откуда пришло содержимое. Данные, а не доступ к файловой системе. */
export interface RecordSource {
  path: string;
  /** Раздел вычисляет вызывающая сторона по `paths` манифеста. */
  section?: SectionKey;
}

export type Eol = 'lf' | 'crlf';

export interface WorkRecord {
  id: string;
  /** Строка, а не RecordType: незнакомый тип — предупреждение, а не отказ. */
  type: string;
  status: string;
  title: string;
  /** Front matter целиком, включая незнакомые поля: они сохраняются при записи. */
  data: Readonly<Record<string, unknown>>;
  links: Readonly<Partial<Record<LinkKind, readonly string[]>>>;
  body: string;
  eol: Eol;
  source: RecordSource;
}

export type VerificationResult = 'passed' | 'failed' | 'skipped' | 'blocked';

export interface Report {
  run_id?: string;
  measurements?: Record<string, { name: string; value: number; unit: string }[]>;
  contract: string;
  runner: string;
  started_at: string;
  total?: number;
  failed?: number;
  /** Ручная отметка: кто проверил и что именно (docs/02-workspace-contract.md). */
  checked_by?: string;
  note?: string;
  /** Вид проверки, принятой вручную без прогона сборки (unit, integration, metric…). */
  verification_kind?: string;
  /** Шаги ручной проверки с результатом по каждому (R-0061). */
  steps?: { text: string; expected?: string; state: string }[];
  /** Версия сборки или релиза, на котором шёл прогон (R-0062). */
  build?: string;
  /** Причины итога `blocked`: V-номер → «что мешает» (R-0098). */
  reasons?: Record<string, string>;
  /** Вложения к проверкам: V-номер → пути файлов в `attachments/` (R-0099). */
  attachments?: Record<string, string[]>;
  verifications: Record<string, VerificationResult>;
}

export interface Policy {
  require_approved_docs_before_dev?: boolean;
  require_verification_before_done?: boolean;
  stale_in_progress_days?: number;
  /** Сколько файлов уходит в один запрос на карты (docs/07-maps.md). */
  map_portion_files?: number;
  /** Через сколько дней справка считается устаревшей (docs/13-reference.md); по умолчанию 180. */
  reference_stale_days?: number;
  /** Требовать владельца у возможностей must/now (T-0044); по умолчанию выключено. */
  require_capability_owner?: boolean; /** Сверка пачки: задача не идёт в ready с пробелами в требованиях и проверках (R-0092); по умолчанию выключено. */ require_batch_check_before_ready?: boolean;
}

/**
 * Другой DocDD-проект как источник общих практик — путь к его корню и теги,
 * по которым подключаются его decision/design (docs/11-shared-sources.md).
 * Путь не обязан лежать внутри корня ЭТОГО проекта: источник — отдельный,
 * независимо провалидированный корень, а не подпапка (docs/01-architecture.md,
 * «Безопасность»).
 */
export interface SharedSource {
  path: string;
  tags?: string[];
}

/**
 * Правила архитектуры проекта (docs/07-maps.md, «Модули и публичный вход»).
 * Нет секции — нет проверки. Пути — от корня проекта.
 */
export interface ArchitectureConfig {
  profile?: string;
  /** Вход модуля по языкам; нет ключа — соглашение языка. */
  entries?: Record<string, string[]>;
  /** Технический общий код: домена не знает. */
  shared?: string[];
  /** Общие бизнес-понятия с несколькими владельцами: импортируют только shared. */
  kernel?: string[];
  siblings?: 'via-entry' | 'via-parent';
  layers?: { root: string; order: string[]; slices?: 'isolated' | 'via-entry'; unsliced?: string[] }[];
  /** Файлы вне проверки границ (docs/12-practice-rules.md); дополняет встроенный список. */
  ignore?: string[];
  /** Снять часть встроенного `ignore`. */
  unignore?: string[];
  /** Вид входа: `closed` — снаружи только вход, `open` — публичны подмодули без `_`. */
  modules?: { path: string; entry: 'open' | 'closed' }[];
  /** Модули под этими путями друг друга не знают. */
  independent?: string[];
  /** Запрет «откуда → куда» с причиной. */
  forbidden?: { from: string; to: string[]; why?: string; source?: string }[];
  /** Ключ правила → запись-источник (`A-0023`, `[docdd] A-0003`); нет у секции манифеста. */
  sources?: Record<string, string>;
}

export interface ProjectManifest {
  default_map?: string | null;
  contract: string;
  project: { id: string; name: string; description?: string; /** Пояс IANA: по нему время в журнале (ADR-0039). */ timezone?: string };
  paths: Partial<Record<SectionKey, string>>;
  sources?: { code?: string[]; docs?: string[]; client?: string[]; tests?: string[]; inbox?: string[]; shared?: SharedSource[] };
  roles?: { id: string; name: string }[];
  /** Команда проекта: логин и роли человека в этом проекте (docs/adr/0020-people-roles-permissions.md). */
  team?: { login: string; roles: string[]; deny?: string[] }[]; /** Метрики продукта из Prometheus для обзора (docs/04-ui.md, «Наблюдаемость»). */ observability?: { url?: string; dashboard?: string; queries?: { id: string; label: string; query: string; unit?: string; warn?: number }[] };
  /** Необязательные ворота: `expected_result` держит переход в ready (R-0108). */
  gates?: { expected_result?: boolean };
  policy?: Policy;
  architecture?: ArchitectureConfig;
  /** Стеки и снимки экранов (docs/16-design-system.md). */
  design?: DesignManifest; /** Карты проекта (docs/adr/0028-custom-maps.md). */ maps?: MapsManifest;
}

export interface DesignManifest {
  stacks?: { id: 'nuxt-ui' | 'expo' | 'compose' | 'swiftui'; files?: Record<string, string>; package?: string; /** Выгрузка каталога историй стека из CI. */ catalog?: string }[]; /** Выгрузка Storybook проекта: `index.json` или каталог с ним. */ catalog?: string; /** Каталог снимков историй: `<каталог>/<стек>/<id истории>.png`. */ snapshots?: string;
  /** Каталог снимков экранов от корня проекта. */
  screens?: string;
  /** Каталог эталонных макетов экранов. */
  mockups?: string;
  widths?: number[];
  /** Темы снимков; не названы — все темы проекта. */
  themes?: string[];
}

/** Умолчания политики повторяют `default` из project.schema.json. */
export const DEFAULT_POLICY: Required<Pick<Policy, 'require_approved_docs_before_dev' | 'require_verification_before_done'>> = {
  require_approved_docs_before_dev: true,
  require_verification_before_done: true
};

export function violation(
  code: ViolationCode,
  id: string | null,
  path: string,
  message: string
): Violation {
  return { code, level: VIOLATION_LEVELS[code], id, path, message };
}

/**
 * Формы ответов внутреннего API (docs/03-server-api.md). Браузер видит только
 * их: о путях и файлах он не знает.
 */

export interface VerificationOutcome {
  state: VerificationResult;
  /** Время начала прогона, из которого взят результат. */
  at: string;
  runner: string;
  /** Только у ручной отметки: имя проверившего и что проверено. */
  checkedBy?: string;
  note?: string;
  /** Вид проверки в ручной приёмке автоматической проверки: экран подписывает «прогона сборки не было». */
  manualKind?: string;
  /** Причина итога `blocked` — что мешает проверить (R-0098). */
  reason?: string;
}

export interface IndexRecord {
  id: string;
  type: string;
  title: string;
  status: string;
  owner: string | null;
  created: string | null;
  updated: string | null;
  phase: string | null;
  tags: string[];
  path: string;
  section: SectionKey | null;
  links: Partial<Record<LinkKind, string[]>>;
  /** Обратные связи: в файлах их нет, их строит приложение. */
  backlinks: Partial<Record<LinkKind, string[]>>;
  /** Незнакомые поля front matter: приложение их не понимает, но обязано вернуть. */
  extra: Record<string, unknown>;
  /** Версия содержания записи: клиент возвращает её при правке (оптимистическая блокировка). */
  version?: string;
}

export interface IssueDto {
  severity: Severity;
  code: ViolationCode;
  recordId: string | null;
  path: string;
  message: string;
}

export interface ProjectIndex {
  project: { id: string; name: string; contract: string; roles: { id: string; name: string }[]; team?: { login: string; roles: string[] }[] };
  builtAt: string;
  /** Отпечаток файлов, по которому кэш понимает, что устарел. */
  fingerprint: string;
  records: IndexRecord[];
  verificationResults: Record<string, VerificationOutcome>;
  /** Все прогоны, а не только последний результат на проверку (docs/03-server-api.md). */
  reports: Report[];
  issues: IssueDto[];
}

/** Запись проекта в списке приложения — единственные собственные данные. */
export interface ProjectEntry {
  id: string;
  name: string;
  root: string;
  lastOpenedAt: string;
}

export interface DiagramBlock {
  /** `inline` — блок ```mermaid в тексте, `file` — вставленный .mmd. */
  kind: 'inline' | 'file';
  source: string;
  path?: string;
  caption?: string;
  error?: string;
}

export interface RecordAction {
  status: string;
  /** Подпись кнопки: слова для человека, а не имя статуса из контракта. */
  label: string;
  allowed: boolean;
  blockers: { code: string; message: string }[];
}

export interface MapClaimView {
  structure: string;
  side: 'added' | 'removed';
  label: string;
  path: string;
  line: number;
  /** `ok`, `missing`, `stale`, `still_present` или `pending` — сверять ещё рано. */
  verdict: string;
}

export interface MapView {
  problems: { structure: string; message: string }[];
  claims: MapClaimView[];
  /** Тексты mermaid не строим на сервере: экран рисует то, что уже сложил. */
  structures: string[];
}

export interface RecordDetail {
  record: IndexRecord;
  /** Тело документа в исходном markdown: приложение его не переписывает. */
  body: string;
  eol: Eol;
  diagrams: DiagramBlock[];
  actions: RecordAction[];
  /** Только у записей типа `map`. */
  map?: MapView;
  issues: IssueDto[];
  verifications: Record<string, VerificationOutcome>;
}

/** Стиль связи пользовательской карты — один из пяти стилей функциональной карты. */
export type CustomRelationStyle = 'depends' | 'uses' | 'feeds' | 'triggers' | 'replaces';

/** Что пользовательская карта берёт у встроенных (docs/adr/0028-custom-maps.md). */
export type CustomMapFeature = 'status' | 'priority' | 'horizon' | 'evidence' | 'links';

/** Определение пользовательской карты, секция `maps.custom` манифеста. */
export interface CustomMapDefinition {
  id: string;
  title: string;
  summary?: string;
  node: { label: string; plural: string };
  relations: { id: string; label: string; style: CustomRelationStyle }[];
  features: CustomMapFeature[];
  /** Незнакомые поля проекта сохраняются при записи манифеста. */
  [key: string]: unknown;
}

export interface MapsManifest {
  thresholds?: { moduleFiles?: number; moduleLines?: number; folderEntries?: number };
  /** Сырые записи: проверяет и отбирает их customDefinitions (server/lib/custom-maps.ts). */
  custom?: unknown[];
  [key: string]: unknown;
}
