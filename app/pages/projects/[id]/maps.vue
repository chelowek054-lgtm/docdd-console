<script setup lang="ts">
import { boundedMapLevels } from '~/utils/map-levels';
import type { ApiFailure } from '~/composables/useProjectIndex';
import type { ArchViolationView, FunctionalMode, MapSelection, MermaidEdge } from '~/utils/map-mermaid';
import { capabilityViews } from '~/utils/functional-view'; import { partitionMapRecords } from '~~/server/lib/course';
import {
  NO_RELATION_MARKS,
  groupLevel,
  overallProgress,
  queueRelationAdd,
  queueRelationRemove,
  relationMarkCount,
  withMarks,
  withRelationMarks, crossLevelRelations, mapLinkBacklinks, inputsNotReady,
  type CapabilityCoverage,
  type Horizon,
  type ImplStatus,
  type Mark,
  type Priority,
  type RelationItem,
  type RelationMarks,
  type StatusFilter
} from '~~/server/lib/functional';
import {
  codeGroupScope,
  flowContext,
  flowGhosts,
  groupFlows,
  codeGroupOf,
  kindScope,
  type FlowItem
} from '~~/server/lib/flow-groups';
import { groupCard, groupModules, groupScope, portsOf } from '~~/server/lib/groups';
import { layerOf } from '~~/server/lib/layers';
import type { ProjectMap } from '~~/server/lib/maps';
import { emptyProjectMap } from '~~/server/lib/maps';
const route = useRoute();
/**
 * Две категории карт (ADR-0035): `strategic` — стратегическая карта (вид `functional`) на экране «Стратегия»,
 * `working` — рабочие карты (шаблоны с движком и свои) на экране «Карты». Страница одна, потому что
 * дерево, граф, правка и сверка у них общие.
 */
const props = withDefaults(defineProps<{ scope?: 'strategic' | 'working' }>(), { scope: 'working' });
const strategic = props.scope === 'strategic';
const projectId = computed(() => String(route.params['id'] ?? '')); const { me: currentUser, allowed } = useMe(projectId);

type MapResponse = ProjectMap & { unverified: number }; type MapKindName = 'functional' | 'codebase' | 'flows' | 'journeys'; const firstKind: MapKindName = strategic ? 'functional' : route.query['fgroup'] || route.query['fkind'] || route.query['fview'] ? 'flows' : route.query['group'] || route.query['view'] ? 'codebase' : 'functional';

const { data, refresh: refreshMap, status } = useFetch<MapResponse | { error: ApiFailure }>(
  () => `/api/projects/${projectId.value}/map?kind=${firstKind}`,
  { key: () => `map:${projectId.value}:${firstKind}` }
);

/** Что стоит за возможностями в процессе — отдельный запрос: ему нужны требования, задачи и отчёты (docs/03-server-api.md). */
const { data: coverageData, refresh: refreshCoverage } = useFetch<{ coverage: Record<string, CapabilityCoverage> } | { error: ApiFailure }>(
  () => `/api/projects/${projectId.value}/map/coverage`,
  // Покрытие и нарушения дорисовываются после показа страницы: на сервере они держали бы ответ.
  { key: () => `coverage:${projectId.value}`, server: false, lazy: true }
);
const coverage = computed(() => (coverageData.value && 'coverage' in coverageData.value ? coverageData.value.coverage : undefined));

interface ArchitectureResponse {
  enabled: boolean;
  findings?: { code: string; from: string; to: string; message: string; evidence?: { path: string; line: number }; map?: string }[];
  checked?: number;
  total?: number;
  unchecked?: Record<string, number>;
  reconcile?: { enabled: boolean; modulesWithoutCapability: string[]; capabilitiesWithoutModule: { id: string; title: string }[] };
}

/** Нарушения архитектуры по подтверждённой карте кода (docs/03-server-api.md, `GET /architecture`). */
const { data: architectureData, refresh: refreshArchitecture } = useFetch<ArchitectureResponse | { error: ApiFailure }>(
  () => `/api/projects/${projectId.value}/architecture`,
  { key: () => `architecture:${projectId.value}`, server: false, lazy: true }
);
const architecture = computed(() => (architectureData.value && 'enabled' in architectureData.value ? architectureData.value : undefined));

/** Стрелкой рисуются нарушения; подсказка «поднять» (`arch_promote`) — только строкой над схемой. */
const violations = computed<ReadonlyMap<string, ArchViolationView>>(() => {
  const found = new Map<string, ArchViolationView>();
  for (const item of architecture.value?.findings ?? []) {
    if (item.code === 'arch_promote') continue;
    const key = violationKey(item.from, item.to);
    if (!found.has(key)) found.set(key, { code: item.code, message: item.message });
  }
  return found;
});

/** Перечитать карту, покрытие и архитектуру вместе: подтверждённая карта или отметка меняет все три. */
async function refresh() {
  await Promise.all([refreshMap(), refreshCoverage(), refreshArchitecture(), refreshLoadedKinds()]);
}

const saving = ref(false);
const draftId = ref('');
const draftFailure = ref<ApiFailure | null>(null);
const creatingTask = ref(false);
const taskId = ref('');
/** Ответ, поправленный моделью: заменяет прошлый, пока его не сохранили. */
const fixed = ref<{ answer: string; contextTokens?: string[] }>();

const { t, tn } = useT(); const { running: fixing, elapsed, outcome, log, stream, cancel } = useModelRequest(() => `${projectId.value}:map-fix`, {
  label: t('maps.fixLabel'),
  onRecovered: (answer) => acceptFix(answer as { answer: string; contextTokens?: string[] })
});

/** Претензии схемы дословно: их и получит модель. */
const problems = computed(() => (draftFailure.value?.blockers ?? []).map((blocker) => blocker.message));

/**
 * Второй ход после отказа схемы: разбор файлов заново не идёт, чинится
 * только форма (docs/07-maps.md, раздел «Ответ не прошёл схему»).
 */
async function askToFix(answer: string) {
  const built = await $fetch<{ prompt: string; contextTokens?: string[] } | { error: ApiFailure }>(
    `/api/projects/${projectId.value}/prompt`,
    { method: 'POST', body: { kind: 'map-fix', answer, problems: problems.value }, ignoreResponseError: true }
  );
  const problem = failureOf(built);
  if (problem) {
    draftFailure.value = problem;
    return;
  }

  const result = await stream<{ answer: string; contextTokens?: string[] }>('/api/llm/ask', {
    prompt: (built as { prompt: string }).prompt,
    projectId: projectId.value, contextTokens: 'contextTokens' in built ? built.contextTokens : []
  });
  if (!result) return;

  acceptFix(result);
}

function acceptFix(result: { answer: string; contextTokens?: string[] }) {
  fixed.value = result;
  draftFailure.value = null;
}

/** Ответ модели сохраняется черновиком: подтверждает человек, а не приложение. */
async function saveDraft(answer: string, contextTokens: string[], title?: string) {
  saving.value = true;
  draftFailure.value = null;
  draftId.value = '';
  try {
    const response = await $fetch(`/api/projects/${projectId.value}/map/draft`, {
      method: 'POST',
      body: { answer, source: 'model', contextTokens, ...(title ? { title } : {}) },
      ignoreResponseError: true
    });
    const problem = failureOf(response);
    if (problem) {
      draftFailure.value = problem;
      return;
    }
    draftId.value = (response as { record?: { id: string } }).record?.id ?? '';
    taskId.value = '';
    await refresh();
  } finally {
    saving.value = false;
  }
}

/**
 * Пока карта-черновик не подтверждена, а связанная задача не закрыта, узлы и
 * рёбра, которые она объявила, помечаются на диаграмме как не совпадающие с
 * кодовой базой (`server/lib/maps.ts`, `pending`) — тот же смысл, что несёт
 * `affects`/`change: feature` в правиле `task_maps_unapproved`
 * (`server/lib/rules.ts`), просто заведённый одной кнопкой, а не руками
 * через «Новая запись» на экране задач.
 */
async function createImplementingTask() {
  if (!draftId.value) return;
  creatingTask.value = true;
  try {
    const response = await $fetch(`/api/projects/${projectId.value}/records`, {
      method: 'POST',
      body: {
        type: 'task',
        title: t('t83.m2.m.task', { id: draftId.value }),
        change: 'feature',
        links: { affects: [draftId.value] }
      },
      ignoreResponseError: true
    });
    const problem = failureOf(response);
    if (problem) {
      draftFailure.value = problem;
      return;
    }
    taskId.value = (response as { record?: { id: string } }).record?.id ?? '';
  } finally {
    creatingTask.value = false;
  }
}

function onAnswer() {
  draftId.value = '';
  draftFailure.value = null;
  fixed.value = undefined;
  taskId.value = '';
}

const { index, refresh: refreshIndex } = useProjectIndex(projectId);
/** Подтверждённая карта меняет и картину, и список записей: перечитываем оба. */
async function onMapRecordsChanged() {
  await Promise.all([refresh(), refreshIndex()]);
}

/** Карты, которые есть, но в картину не входят: черновики и заменённые. */
const aside = computed(() => {
  const records = (index.value?.records ?? []).filter((record) => record.type === 'map');
  return {
    drafts: records.filter((record) => record.status === 'draft' || record.status === 'review'),
    superseded: records.filter((record) => record.status === 'superseded')
  };
});

const failure = computed(() => failureOf(data.value));
const extraKinds = reactive<Partial<Record<MapKindName, Partial<MapResponse>>>>({}); const map = computed(() => (failure.value ? null : mergedMap(data.value as Partial<MapResponse> | null)));

/**
 * Записи карт видны всегда, а не только когда картина пуста (docs/04-ui.md,
 * «Карты»): черновик от «Обновить карты» не должен находиться только по
 * номеру, мелькнувшему в ответе. Пустая строка не показывается.
 */
/** Сколько записей — смены курса (их показывает «История курса»). */
const courseCount = computed(() => map.value?.functional.history?.length ?? 0);
const mapRecords = computed(() => {
  const maps = (index.value?.records ?? [])
    .filter((record) => record.type === 'map')
    .sort((a, b) => a.id.localeCompare(b.id));
  // Смены курса показывает «История курса»; здесь — живые карты и всё, что ждёт подтверждения (R-0095).
  const course = new Set(partitionMapRecords(maps.filter((record) => record.status === 'approved'), map.value?.functional.history ?? []).course.map((record) => record.id));
  const all = maps.filter((record) => !course.has(record.id));
  const waiting = (status: string) => status === 'draft' || status === 'review';
  // Ждущие — наверх, с «Подтвердить»; остальное — в свёрнутый архив (R-0146).
  return {
    pending: all.filter((record) => waiting(record.status)),
    archive: [
      { label: t('maps.grp.approved'), records: all.filter((record) => record.status === 'approved') },
      { label: t('maps.grp.out'), records: all.filter((record) => record.status !== 'approved' && !waiting(record.status)) }
    ].filter((group) => group.records.length > 0)
  };
});

/**
 * Группы кодовой карты — уровень над модулями (docs/07-maps.md, «Группы:
 * уровень над модулями»; docs/04-ui.md, «Группы кодовой карты»). Три уровня
 * экрана: обзор групп, одна группа целиком, выбранный модуль с соседями из
 * других групп. Режим и открытая группа живут в адресе — ссылкой можно
 * поделиться.
 */
const router = useRouter();

/** Больше стольких модулей (и хотя бы две группы) — экран открывается обзором групп, а не всеми модулями разом. */
const GROUPED_CODEMAP = 40;

const grouping = computed(() => {
  const value = map.value;
  // Объявленные картой группы сильнее автоматических (docs/07-maps.md).
  return value ? groupModules(value.codemap.modules, value.codemap.imports, value.codemap.groups) : null;
});

const codemapMode = computed<'groups' | 'group' | 'all'>(() => {
  const found = grouping.value;
  if (!found) return 'all';
  if (found.byId.has(String(route.query['group'] ?? '')) || nestedGroupAsked()) return 'group';
  const wanted = String(route.query['view'] ?? '');
  if (wanted === 'all' || found.groups.length < 2) return 'all';
  if (wanted === 'groups') return 'groups';
  return (map.value?.codemap.modules.length ?? 0) > GROUPED_CODEMAP ? 'groups' : 'all';
});
const openGroupId = computed(() => (codemapMode.value === 'group' ? String(route.query['group']) : ''));
const openGroupInfo = computed(() => (openGroupId.value && grouping.value ? groupCard(grouping.value, openGroupId.value) : null));

/** id → название возможности функциональной карты: карточка группы называет, какую возможность она реализует. */
const capabilityTitles = computed(() => Object.fromEntries(
  (map.value?.functional.capabilities ?? []).map((item) => [item.id, item.title ?? item.id])
));

/** Выбранный модуль открытой группы — его соседи из других групп показываются «призраками». */

function goTo(query: { view?: string; group?: string }) {
  selection.value = null;
  void router.push({ query: { ...route.query, view: undefined, group: undefined, open: undefined, depth: undefined, ...query } });
}
const enterGroup = (groupId: string) => goTo({ group: groupId });

/**
 * Группы на потоках данных (docs/07-maps.md, «Потоки данных», «Группы и
 * здесь»): группы кода те же, что у кодовой карты, источники — по `kind`.
 * Те же три уровня экрана: обзор «группы кода ↔ виды источников», группа кода
 * или вид источников целиком, выбранный узел с соседями из других групп.
 * В адресе — `fview`, `fgroup` (группа кода), `fkind` (вид источников).
 */
const flowCtx = computed(() => {
  const value = map.value;
  return value && grouping.value ? flowContext(grouping.value, value.userflow.screens, value.dataflow.sources) : null;
});
const flowGrouping = computed(() => (flowCtx.value && map.value ? groupFlows(map.value.dataflow.flows, flowCtx.value) : null));

/** Больше стольких узлов (модули «откуда» и источники) — обзор, а не всё разом; хватает двух групп кода. */
const flowMode = computed<'groups' | 'code' | 'kind' | 'all'>(() => {
  const found = flowGrouping.value;
  if (!found || found.links.length === 0) return 'all';
  if (found.codeGroups.some((group) => group.id === String(route.query['fgroup'] ?? ''))) return 'code';
  if (found.kinds.some((item) => item.kind === String(route.query['fkind'] ?? ''))) return 'kind';
  const wanted = String(route.query['fview'] ?? '');
  if (wanted === 'all' || found.codeGroups.length < 2) return 'all';
  if (wanted === 'groups') return 'groups';
  const value = map.value;
  const nodes = new Set([...(value?.dataflow.flows ?? []).map((flow) => flow.from), ...(value?.dataflow.sources ?? []).map((source) => source.id)]);
  return nodes.size > GROUPED_CODEMAP ? 'groups' : 'all';
});
const flowGroupId = computed(() => (flowMode.value === 'code' ? String(route.query['fgroup']) : ''));
const flowKindId = computed(() => (flowMode.value === 'kind' ? String(route.query['fkind']) : ''));
const flowScopeKey = computed(() => `${flowMode.value}:${flowGroupId.value}:${flowKindId.value}`);
const flowCanSwitch = computed(() => (flowGrouping.value?.codeGroups.length ?? 0) >= 2);
const flowGroupTitle = computed(() => flowGrouping.value?.codeGroups.find((group) => group.id === flowGroupId.value)?.title ?? flowGroupId.value);

function goFlow(query: { fview?: string; fgroup?: string; fkind?: string }) {
  selection.value = null;
  void router.push({ query: { ...route.query, fview: undefined, fgroup: undefined, fkind: undefined, ...query } });
}
const showFlowGroups = () => goFlow({ fview: 'groups' });
const showAllFlows = () => goFlow({ fview: 'all' });
function enterFlow(target: { type: 'code' | 'kind'; id: string }) {
  goFlow(target.type === 'code' ? { fgroup: target.id } : { fkind: target.id });
}

/** Что рисует кодовая карта сейчас: все модули или модули одной группы с импортами между ними. */
const scopeCodemap = computed(() => {
  const value = map.value;
  if (!value) return null;
  if (codemapMode.value !== 'group' || !grouping.value) return value.codemap;
  // Модуль, названный только в импорте, — тоже участник группы: со слоем по папке он входит в чипы слоёв наравне с описанными.
  const declared = new Map(value.codemap.modules.map((item) => [item.id, item]));
  if (isTreeGroup(openGroupId.value) || !grouping.value.byId.has(openGroupId.value)) return nestedScope(value.codemap, openGroupId.value);
  const members = grouping.value.byId.get(openGroupId.value)?.members ?? [];
  return {
    modules: members.map((member) => declared.get(member.id) ?? { id: member.id }),
    imports: groupScope(grouping.value, openGroupId.value, value.codemap.imports).imports as typeof value.codemap.imports
  };
});

/** Смена области — повод забыть выбор слоёв: у другой группы свои слои. */
const scopeKey = computed(() => `${codemapMode.value}:${openGroupId.value}`);
watch([scopeKey, flowScopeKey], () => {
  chosenHiddenLayers.value = null;
  selection.value = null;
});

/**
 * Слои кодовой базы — чипы над диаграммой. Клик изолирует: остаётся виден
 * только этот слой, повторный клик по нему же возвращает все. Скрытые
 * запоминаются по имени слоя, а не по индексу — переживают «Обновить карты»
 * и новые слои сами не пропадают из списка.
 */
const allLayers = computed(() => {
  const set = new Set<string>();
  for (const item of scopeCodemap.value?.modules ?? []) set.add(layerOf(item));
  return [...set].sort();
});

/**
 * Крупная кодовая база — та, что при полной раскладке mermaid ощутимо
 * подвешивает вкладку (сотни модулей, тысячи пересечений линий). Порог
 * приблизительный: важно не точное число, а сам факт, что рисовать всё
 * разом больше не бесплатно (docs/07-maps.md, «Крупная кодовая база»).
 */
const LARGE_CODEMAP = 150;
const isLargeCodemap = computed(() => (scopeCodemap.value?.modules.length ?? 0) > LARGE_CODEMAP);

// One level is already bounded. Only an explicit user filter may hide layers.
const chosenHiddenLayers = ref<Set<string> | null>(null);
const hiddenLayers = computed(() => chosenHiddenLayers.value ?? new Set<string>());
function toggleLayer(layer: string) {
  const isolated = hiddenLayers.value.size === allLayers.value.length - 1 && !hiddenLayers.value.has(layer);
  chosenHiddenLayers.value = isolated ? new Set() : new Set(allLayers.value.filter((item) => item !== layer));
}

/**
 * Кодовая база с вычетом скрытых слоёв — рёбра к спрятанному модулю тоже
 * прячутся. Диаграмма строится заново на каждый клик по чипу (mermaid не
 * умеет иначе), но раз слоёв на экране всегда один-два, а не все разом,
 * пересборка остаётся дешёвой даже на крупной базе (docs/04-ui.md, «Карты»).
 */
const filteredCodemap = computed(() => {
  const value = scopeCodemap.value;
  if (!value || hiddenLayers.value.size === 0) return value;
  const visible = new Set(
    value.modules.filter((item) => !hiddenLayers.value.has(layerOf(item))).map((item) => item.id)
  );
  return {
    modules: value.modules.filter((item) => visible.has(item.id)),
    imports: value.imports.filter((edge) => visible.has(edge.from) && visible.has(edge.to))
  };
});

/**
 * Кодовая карта в открытой группе: порты обведены, а у выбранного модуля
 * появляются соседи из других групп. Обзор групп — отдельная диаграмма.
 */
const codemapView = computed(() => {
  const value = map.value;
  const found = grouping.value;
  if (!value || !found) return null;
  if (codemapMode.value === 'groups') return groupOverviewMermaid(found, violations.value);

  const base = filteredCodemap.value ?? value.codemap;
  if (codemapMode.value === 'all') return codemapMermaid({ ...value, codemap: base }, { violations: violations.value });

  const near = groupBoundary(found, openGroupId.value, value.codemap.modules, value.codemap.imports);
  return codemapMermaid({ ...value, codemap: base }, {
    violations: violations.value,
    ports: portsOf(found, openGroupId.value, value.codemap.imports),
    ghosts: near.ghosts,
    ghostImports: near.imports,
    ghostCards: new Map(near.ghosts.flatMap((ghost) => {
      const card = ghost.collapsed ? groupCard(found, ghost.groupId) : null;
      return card ? [[ghost.groupId, card] as const] : [];
    }))
  });
});

/** Источники и потоки открытой группы кода или вида источников. */
const flowScopeValue = computed(() => {
  const value = map.value;
  const ctx = flowCtx.value;
  if (!value || !ctx) return null;
  if (flowMode.value === 'code') return codeGroupScope(ctx, flowGroupId.value, value.dataflow.flows);
  if (flowMode.value === 'kind') return kindScope(ctx, flowKindId.value, value.dataflow.flows);
  return null;
});

const dataflowView = computed(() => {
  const value = map.value;
  const ctx = flowCtx.value;
  const found = flowGrouping.value;
  if (!value || !ctx || !found || flowMode.value === 'all') return null;

  if (flowMode.value === 'groups') {
    const cards = new Map(found.codeGroups.flatMap((group) => {
      const card = grouping.value ? groupCard(grouping.value, group.id) : null;
      return card ? [[group.id, card] as const] : [];
    }));
    return flowOverviewMermaid(found, cards);
  }

  const scope = flowScopeValue.value;
  if (!scope) return null;
  const restricted = (flows: FlowItem[]) => ({ ...value, dataflow: { sources: scope.sources as typeof value.dataflow.sources, flows: flows as typeof value.dataflow.flows } });

  if (flowMode.value === 'kind') {
    // Группы кода, что трогают источники этого вида: по одному узлу и одному потоку на источник, а не каждый модуль.
    const seen = new Set<string>();
    const rewritten = scope.flows.flatMap((flow) => {
      const groupId = codeGroupOf(flow.from, ctx);
      const title = found.codeGroups.find((group) => group.id === groupId)?.title ?? groupId;
      const key = `${title}>${flow.to}>${flow.direction}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ ...flow, from: title }];
    });
    return dataflowMermaid(restricted(rewritten));
  }

  const near = flowGhosts(ctx, flowGroupId.value, undefined, value.dataflow.flows);
  return dataflowMermaid(restricted(scope.flows), {
    selectableFrom: true,
    ghosts: near.ghosts,
    ghostFlows: near.flows,
    ghostCards: new Map(near.ghosts.flatMap((ghost) => {
      const card = ghost.collapsed && grouping.value ? groupCard(grouping.value, ghost.groupId) : null;
      return card ? [[ghost.groupId, card] as const] : [];
    }))
  });
});

/** Выбранный узел группы кода — по нему диаграмма держит фокус. */

/** Переключатель «Группы» / «Все …» — у кодовой карты и у потоков данных, когда есть из чего выбирать. */
const hasGroupSwitch = computed(() => {
  if (shown.value === 'codemap') return !!grouping.value && grouping.value.groups.length >= 2;
  if (shown.value === 'dataflow') return flowCanSwitch.value;
  return false;
});
const allShown = computed(() => (shown.value === 'dataflow' ? flowMode.value === 'all' : codemapMode.value === 'all'));
const flowKindLabel = computed(() => {
  const labels: Record<string, string> = {
    file: t('maps.fk.file'), http: 'http', db: t('maps.fk.db'), queue: t('maps.fk.queue'), env: t('maps.fk.env'), memory: t('maps.fk.memory')
  };
  return labels[flowKindId.value] ?? (flowKindId.value === 'unknown' ? t('maps.fk.unknown') : flowKindId.value);
});

/** Узлы-призраки: полупрозрачные (0.65), а не 0.5 — это другое, чем «карта не устоялась». */

/**
 * Узлы, объявленные картой, которая ещё не устоялась (`server/lib/maps.ts`,
 * `pending`) — рисуются полупрозрачными во всех видах (2D и 3D читают то же
 * поле каждый по-своему, MermaidDiagram.vue берёт его отдельным id-списком,
 * т.к. не получает полный `nodes`).
 */

/**
 * Состояние реализации функциональной карты: отметки, ещё не сохранённые в
 * карту, лежат здесь и накладываются поверх картины — их видят и дерево, и
 * граф, и «Проверить по коду» кладёт сюда же (docs/04-ui.md, «Функциональная
 * карта»). Фильтр по состоянию — тоже общий.
 */
const marks = ref<Record<string, Mark>>({});
/** Несохранённые связи — пачка на экране, как отметки (docs/04-ui.md, «Связи — тоже пачкой»). */
const relationMarks = ref<RelationMarks>(NO_RELATION_MARKS);
const statusFilter = ref<StatusFilter | null>(null);
const functionalEffective = computed(() => {
  const source = map.value?.functional;
  return {
    capabilities: withMarks(source?.capabilities ?? [], marks.value),
    relations: withRelationMarks(source?.relations ?? [], relationMarks.value)
  };
});
/** Сквозные связи функциональной карты — по умолчанию не рисуются, инспектор показывает их у выбранного узла (R-0089). */
/** Связи между картами (R-0086): ссылки возможностей и обратная сторона для узлов других карт. */
const mapBacklinks = computed(() => Object.fromEntries(mapLinkBacklinks(functionalEffective.value.capabilities)));
const capabilityMapLinks = computed(() => Object.fromEntries(functionalEffective.value.capabilities.filter((item) => item.mapLinks?.length).map((item) => [item.id, [...(item.mapLinks ?? [])]])));
/** Контракт блока (R-0088): входы и выходы возможностей, у входов-записей — готовы ли они. */
const capabilityContracts = computed(() => {
  const status = new Map((index.value?.records ?? []).map((record) => [record.id, record.status]));
  return Object.fromEntries(functionalEffective.value.capabilities.filter((item) => item.inputs?.length || item.outputs?.length).map((item) => [item.id, {
    inputs: [...(item.inputs ?? [])], outputs: [...(item.outputs ?? [])],
    notReady: inputsNotReady(item, (id) => status.get(id) ?? null).map((entry) => entry.input)
  }]));
});
const crossLevel = computed(() => crossLevelRelations(functionalEffective.value.capabilities, functionalEffective.value.relations));
const functionalProgress = computed(() => overallProgress(functionalEffective.value.capabilities));

/**
 * Уровни, режимы и фильтры графа состояния (docs/04-ui.md, «Уровни графа»,
 * «Режимы окраски», «Фильтры»). Уровень, группа и режим живут в адресе —
 * ссылкой можно поделиться; фильтры только на экране.
 */
const GROUPED_FUNCTIONAL = 25;
const functionalGroups = computed(() => groupLevel(functionalEffective.value.capabilities, functionalEffective.value.relations));
const capLevel = computed<'groups' | 'group' | 'all'>(() => {
  const found = functionalGroups.value.groups;
  if (found.some((group) => group.id === String(route.query['capgroup'] ?? ''))) return 'group';
  const wanted = String(route.query['capview'] ?? '');
  if (wanted === 'all' || found.length < 2) return 'all';
  if (wanted === 'groups') return 'groups';
  return functionalProgress.value.total > GROUPED_FUNCTIONAL ? 'groups' : 'all';
});
const capGroupId = computed(() => (capLevel.value === 'group' ? String(route.query['capgroup']) : ''));
const capGroupTitle = computed(() => functionalGroups.value.groups.find((group) => group.id === capGroupId.value)?.title ?? capGroupId.value);

/** Режим окраски; «Покрытие» и «Риски» — только когда покрытие загружено. */
const capMode = computed<FunctionalMode>(() => {
  const wanted = String(route.query['capmode'] ?? '');
  if (wanted === 'order') return 'order';
  return (wanted === 'coverage' || wanted === 'risks') && coverage.value ? wanted : 'state';
});
const capModeModel = computed<FunctionalMode>({
  get: () => capMode.value,
  set: (value) => { void router.replace({ query: { ...route.query, capmode: value === 'state' ? undefined : value } }); }
});

const hiddenKinds = ref<string[]>([]);
const planPriority = ref<Priority | 'none' | null>(null);
const planHorizon = ref<Horizon | 'none' | null>(null);
const onlyRisks = ref(false); const myZone = ref(false); // «Моя зона» (T-0044): только возможности, где владелец — вошедший
/** Выбранная возможность: от неё — соседи-призраки и влияние. */
const capFocus = ref<string | null>(null);
const impactOn = ref(false);

const kindCounts = computed(() => {
  const counts: Record<string, number> = {};
  for (const relation of functionalEffective.value.relations) counts[relation.type] = (counts[relation.type] ?? 0) + 1;
  return counts;
});

function goCap(query: { capview?: string; capgroup?: string; open?: string; depth?: string }) {
  selection.value = null;
  void router.push({ query: { ...route.query, capview: undefined, capgroup: undefined, depth: undefined, open: undefined, ...query } });
}
const enterCapGroup = (groupId: string) => goCap({ capgroup: groupId });

function removeRelation(relation: { from: string; to: string; type: string }) {
  relationMarks.value = queueRelationRemove(relationMarks.value, relation, map.value?.functional.relations ?? []);
}

/** «Занести связи» из «Предложить связи»: в пачку на экране, не в карту. */
function applyRelations(rows: RelationItem[]) {
  let next = relationMarks.value;
  for (const row of rows) next = queueRelationAdd(next, row, map.value?.functional.relations ?? []);
  relationMarks.value = next;
}

/** Выбрать возможность из списка «Можно начинать»: карточка открывается, как после клика по узлу. */
function selectCapability(id: string) {
  const item = functionalEffective.value.capabilities.find((candidate) => candidate.id === id);
  if (!item) return;
  const view = capabilityViews(functionalEffective.value.capabilities, functionalEffective.value.relations, coverage.value).get(id);
  selection.value = {
    kind: 'node', id, title: item.title, summary: item.summary, note: item.note,
    declaredBy: item.declaredBy, declaredAt: item.declaredAt, declaredByRole: item.declaredByRole,
    pending: item.pending, capability: true, ...(view ? { capabilityView: view } : {})
  };
}


/** «Занести отметки» из «Проверить по коду»: в несохранённые отметки, не в карту. */
function applyChecks(rows: { id: string; status: ImplStatus; note: string }[]) {
  const next = { ...marks.value };
  for (const row of rows) next[row.id] = { status: row.status, note: row.note };
  marks.value = next;
}

/** Закрыть вкладку с несохранёнными отметками — браузер предупредит о потере. */
function warnUnsaved(event: BeforeUnloadEvent) {
  if (Object.keys(marks.value).length === 0 && relationMarkCount(relationMarks.value) === 0) return;
  event.preventDefault();
}
onMounted(() => window.addEventListener('beforeunload', warnUnsaved));
onUnmounted(() => window.removeEventListener('beforeunload', warnUnsaved));

const views = computed(() => {
  const value = map.value;
  if (!value) return [];
  const all = [
    {
      key: 'codemap',
      title: t('maps.v.codemap'),
      question: t('maps.q.codemap'),
      count: t('maps.c.codemap', { a: value.codemap.modules.length || ((data.value as { summary?: Record<string, number> } | null)?.summary ?? {}).modules || 0, b: value.codemap.imports.length || ((data.value as { summary?: Record<string, number> } | null)?.summary ?? {}).imports || 0 }),
      ...(codemapDepth.value ?? codemapView.value ?? codemapMermaid(value))
    },
    {
      key: 'dataflow',
      title: t('maps.v.dataflow'),
      question: t('maps.q.dataflow'),
      count: t('maps.c.dataflow', { a: value.dataflow.sources.length || ((data.value as { summary?: Record<string, number> } | null)?.summary ?? {}).sources || 0, b: value.dataflow.flows.length || ((data.value as { summary?: Record<string, number> } | null)?.summary ?? {}).flows || 0 }),
      ...(dataflowDepth.value ?? dataflowView.value ?? dataflowMermaid(value))
    },
    {
      key: 'userflow',
      title: t('maps.v.userflow'),
      question: t('maps.q.userflow'),
      count: t('maps.c.userflow', { a: value.userflow.screens.length || ((data.value as { summary?: Record<string, number> } | null)?.summary ?? {}).screens || 0, b: value.userflow.calls.length || ((data.value as { summary?: Record<string, number> } | null)?.summary ?? {}).calls || 0 }),
      ...userflowMermaid(value, {
        showCalls: route.query['calls'] === '1',
        // Раздел экрана — группа кода его файла: «Общие экраны», «Экраны проекта».
        sectionOf: (file) => {
          const tree = codemapTree();
          if (!file || !tree) return undefined;
          const node = tree.nodes.find((item) => !item.auto && item.members.some((member) => member.id === file));
          return node?.title;
        }
      })
    },
    {
      key: 'functional',
      title: t('maps.v.functional'),
      question: t('maps.q.functional'),
      count: t('maps.c.functional', { a: value.functional.capabilities.length || ((data.value as { summary?: Record<string, number> } | null)?.summary ?? {}).capabilities || 0 }),
      ...(functionalDepth.value ?? functionalMermaid({ ...value, functional: functionalEffective.value }, statusFilter.value, {
        mode: capMode.value,
        level: capLevel.value,
        group: capGroupId.value || null,
        coverage: coverage.value,
        hiddenKinds: new Set(hiddenKinds.value),
        plan: { priority: planPriority.value, horizon: planHorizon.value },
        onlyRisks: onlyRisks.value,
        legendInside: false,
        selected: impactOn.value ? capFocus.value : null,
        impact: impactOn.value
      }))
    }
  ];
  // Стратегическая карта — первой вкладкой и на «Картах», и на «Стратегии» (ADR-0035); рабочие — только заведённые
  // заведённые шаблоны с движком; пока список не пришёл, показываем все три, чтобы вкладки не мигали.
  if (strategic) return all.filter((view) => view.key === 'functional');
  const engines: readonly string[] = customData.value && 'engines' in customData.value ? customData.value.engines : ['codemap', 'dataflow', 'userflow'];
  const shownViews = all.filter((view) => view.key === 'functional' || view.key === 'codemap' || engines.includes(view.key));
  return [...shownViews.filter((view) => view.key === 'functional'), ...shownViews.filter((view) => view.key !== 'functional')];
});

// Ссылка с группой в адресе ведёт на её вкладку, а не на первую (docs/04-ui.md, «Группы кодовой карты»).
const startTab = legacyMapTab(route.query);
const shown = ref<'codemap' | 'dataflow' | 'userflow' | 'functional'>(startTab);
const codeTab = ref<'inventory' | 'graph'>('graph');
const current = computed(() => views.value.find((view) => view.key === shown.value));


/**
 * У функциональной карты свой переключатель — дерево (читает доменный
 * специалист, docs/07-maps.md, «Экран: дерево, граф состояния») или граф
 * состояния — возможности цветом по состоянию и стрелки связей. Текст и узлы
 * уже посчитаны (`functionalMermaid` в `views` выше) — включение режима
 * ничего не пересчитывает.
 */
// Граф — основной вид, дерево — второй (A-0010).
const functionalView = ref<'tree' | 'graph' | 'editor'>('graph');

/**
 * Общий контейнер диаграммы и карточки — цель разворота на весь экран.
 * Карточку телепортируем в него ТОЛЬКО в полноэкранном режиме: иначе её
 * лучше держать в `<body>` — поверх всей страницы, выше панелей диаграммы,
 * а не в общем потоке с ними (docs/04-ui.md, «Карты»).
 */
const stage = ref<HTMLElement | null>(null);
const staged = ref(false);
function onFullscreenChange() {
  const el = document.fullscreenElement;
  staged.value = !!el && (el === stage.value || !!stage.value?.contains(el));
}
onMounted(() => document.addEventListener('fullscreenchange', onFullscreenChange));
onUnmounted(() => document.removeEventListener('fullscreenchange', onFullscreenChange));

const copied = ref(false);
async function copySource() {
  const source = current.value?.text;
  if (!source) return;
  await navigator.clipboard.writeText(source);
  copied.value = true;
  setTimeout(() => { copied.value = false; }, 2000);
}

/**
 * Узел ведёт к коду, ребро — к свидетельству (docs/04-ui.md, «Карты»):
 * карточка открывается сбоку, диаграмма остаётся под рукой.
 */
const selection = ref<MapSelection | null>(null);
// Выбранная возможность ведёт соседей-призраков и влияние; призрак выбором не становится.
watch(selection, (value) => {
  if (!value) {
    capFocus.value = null;
    impactOn.value = false;
    return;
  }
  if (value.kind === 'node' && value.capability && !value.ghost && value.capabilityView && capFocus.value !== value.id) {
    capFocus.value = value.id;
    impactOn.value = false;
  }
});
function onNodeClick(id: string) {
  const node = current.value?.nodes?.[id];
  if (!node) return; // Нет метаданных — карте нечего показать (functional map, неизвестный узел).
  // На обзоре узел — группа: карточка группы, а не файла.
  if ((shown.value === 'codemap' && codemapMode.value === 'groups' && node.group)
    || (shown.value === 'dataflow' && flowMode.value === 'groups' && node.group)) {
    selection.value = { kind: 'group', ...(node.group as NonNullable<typeof node.group>) };
    return;
  }
  selection.value = { kind: 'node', ...node };
  // Выбранный модуль открытой группы показывает соседей из других групп; призрак выбором не становится.
}
function onNodeDblClick(id: string) {
  const node = current.value?.nodes?.[id];
  if (shown.value === 'codemap' && codemapMode.value === 'groups' && node?.group) enterGroup(node.group.groupId);
  else if (shown.value === 'codemap' && node && !node.ghost && isTreeGroup(node.id)) enterGroup(node.id);
  if (shown.value === 'dataflow' && node?.flowGroup) {
    if (node.expandable && node.flowGroup.type === 'code') void router.push({ query: { ...route.query, open: node.flowGroup.id, depth: '1' } });
    else if (flowMode.value === 'groups') enterFlow(node.flowGroup);
  }
  if (shown.value === 'functional' && node?.capabilityGroup) goCap({ open: node.capabilityGroup, depth: '1' });
}
/** «Открыть группу» из карточки: на потоках — группа кода, на кодовой карте — группа модулей. */
function openGroupFromCard(groupId: string) {
  if (shown.value === 'functional') enterCapGroup(groupId);
  else if (shown.value === 'dataflow') enterFlow({ type: 'code', id: groupId });
  else enterGroup(groupId);
}
function onBackgroundClick() {
  selection.value = null;
}
function onEdgeClick(edge: MermaidEdge) {
  if (edge.link) {
    selection.value = { kind: 'link', ...edge.link };
    return;
  }
  selection.value = { kind: 'edge', evidence: edge.evidence, status: edge.status, declaredBy: edge.declaredBy };
}


/** Глубина из адреса: уровень от корня (0 — верхние группы) и раскрытая на месте группа. */
function depthParams(treeIds: ReadonlySet<string>, group = ''): { level: number; open: string | null } | null {
  const rawOpen = String(route.query['open'] ?? '');
  const explicitOpen = treeIds.has(rawOpen) ? rawOpen : null;
  // Legacy depth/all links keep their group but cannot expand the whole tree.
  const open = explicitOpen ?? (treeIds.has(group) ? group : null);
  return open ? { level: 1, open } : null;
}

// --- глубина карт (ADR-0027, T-0095) ---
// Лежит в конце скрипта: карта M-0001 хранит номера строк-свидетельств выше.
// Без вложенности или без ?depth=/?open= все три computed дают null, и экран
// рисует прежние диаграммы (`?? ` в `views`).
// eslint-disable-next-line import/first
import { visibleAt, type Edge as HierarchyEdge, type TreeNode } from '~~/server/lib/hierarchy';
// Отдельной строкой: строка импорта групп выше — свидетельство карт M-0080…M-0082.
import { groupBoundary } from '~~/server/lib/groups';
// eslint-disable-next-line import/first
import { groupTree } from '~~/server/lib/groups';
// eslint-disable-next-line import/first
import { codeTree, foldFlows } from '~~/server/lib/flow-groups';
// eslint-disable-next-line import/first
import { COVERAGE_LABEL, IMPL_LABEL, filterLeaves, isImplStatus, overviewAt, planPredicate } from '~~/server/lib/functional';
// eslint-disable-next-line import/first
import type { LinkCard, MermaidNode } from '~/utils/map-mermaid';

type DepthOutput = ReturnType<typeof functionalMermaid>;
const foldId = (prefix: string, id: string) => `${prefix}_${id.replace(/[^a-zA-Zа-яА-Я0-9]/g, '_')}`;
const foldText = (text: string) => text.replace(/["`]/g, "'").slice(0, 40);

/** Выбранный узел свёрнутой диаграммы: от него — призраки-соседи вне раскрытой группы. */
const foldFocus = ref<string | null>(null);
watch(selection, (value) => {
  if (!value) foldFocus.value = null;
  else if (value.kind === 'node' && !value.ghost) foldFocus.value = value.id;
});

/** Лежит ли узел под раскрытой на месте группой; без раскрытой группы — всё «внутри». */
function underFn(open: string | null, nodes: readonly TreeNode[]): (id: string) => boolean {
  if (!open) return () => true;
  const parent = new Map(nodes.map((node) => [node.id, node.parent]));
  return (id) => {
    let at: string | undefined = id;
    // Счётчик — защита от цикла `parent` в данных проекта.
    for (let guard = 0; at !== undefined && guard < 200; guard += 1) {
      if (at === open) return true;
      at = parent.get(at);
    }
    return false;
  };
}

/** Цвета свёрнутой диаграммы по режимам окраски — те же, что у обычной (map-mermaid.ts, MODE_LOOK). */
const FOLD_LOOK: Record<string, { fill: string; stroke: string; dash?: boolean; width?: number }> = {
  st_implemented: { fill: '#DCFCE7', stroke: '#16A34A' },
  st_partial: { fill: '#FEF3C7', stroke: '#D97706' },
  st_not_implemented: { fill: '#FEE2E2', stroke: '#DC2626' },
  st_unrated: { fill: '#F3F4F6', stroke: '#9CA3AF', dash: true },
  cv_verified: { fill: '#DCFCE7', stroke: '#16A34A' },
  cv_unchecked: { fill: '#ECFCCB', stroke: '#65A30D' },
  cv_no_check: { fill: '#DBEAFE', stroke: '#2563EB' },
  cv_none: { fill: '#F3F4F6', stroke: '#9CA3AF', dash: true },
  cv_failing: { fill: '#FEE2E2', stroke: '#DC2626', width: 3 },
  rk_red: { fill: '#FEE2E2', stroke: '#DC2626', width: 3 },
  rk_orange: { fill: '#FFEDD5', stroke: '#EA580C', width: 2 },
  rk_yellow: { fill: '#FEF3C7', stroke: '#D97706' },
  rk_none: { fill: '#F3F4F6', stroke: '#9CA3AF' },
  or_start: { fill: '#F0FDF4', stroke: '#16A34A', width: 3 },
  or_wait: { fill: '#FEF3C7', stroke: '#D97706' },
  or_done: { fill: '#ECFDF5', stroke: '#86EFAC' },
  or_skip: { fill: '#F3F4F6', stroke: '#9CA3AF', dash: true },
  or_unrated: { fill: '#F3F4F6', stroke: '#9CA3AF', dash: true },
  fold_ghost: { fill: '#FFFFFF', stroke: '#9CA3AF', dash: true }
};
const FOLD_ARROW: Record<string, string> = { depends: '-->', uses: '-.->', feeds: '==>', triggers: '--o', replaces: '--x' };
const FOLD_KIND: Record<string, string> = {
  get depends() { return t('t83.m2.rel.depends'); }, get uses() { return t('t83.m2.rel.uses'); }, get feeds() { return t('t83.m2.rel.feedsIn'); }, get triggers() { return t('t83.m2.rel.triggers'); }, get replaces() { return t('t83.m2.rel.replaces'); }
};
const FOLD_RISK: Record<string, string> = {
  get red() { return t('t83.m2.risk.red'); }, get orange() { return t('t83.m2.risk.orange'); }, get yellow() { return t('t83.m2.risk.yellow'); }, get none() { return t('t83.m2.risk.none'); }
};
const FOLD_ORDER: Record<string, string> = {
  get start() { return t('t83.m2.order.start'); }, get wait() { return t('t83.m2.order.wait'); }, get done() { return t('t83.m2.order.done'); }, get skip() { return t('t83.m2.order.skip'); }, get unrated() { return t('t83.m2.order.unrated'); }
};

interface FoldNode {
  key: string;
  title: string;
  size: number;
  expandable: boolean;
  summary?: string | undefined;
  /** Класс окраски (ключ `FOLD_LOOK`) и строки под названием. */
  cls?: string;
  lines?: string[];
  extra?: Partial<MermaidNode>;
}
interface FoldEdge {
  from: string;
  to: string;
  count: number;
  label: string;
  evidence: MermaidEdge['evidence'];
  status?: MermaidEdge['status'];
  arrow?: string;
  link?: LinkCard;
}

/**
 * Свёрнутая диаграмма: узел с числом под ним и стрелка с числом связей на подписи.
 * С `focus` и `inside` соседи выбранного узла из чужих веток рисуются призраками
 * (пунктир), прочие чужие ветки уходят — как у открытой группы кодовой карты.
 */
function foldedDiagram(
  allNodes: readonly FoldNode[],
  allEdges: readonly FoldEdge[],
  unit: string,
  options: { focus?: string | null; inside?: (key: string) => boolean } = {}
): DepthOutput {
  const inside = options.inside ?? (() => true);
  const focus = options.focus && allNodes.some((node) => node.key === options.focus) ? options.focus : null;
  let nodes = allNodes;
  let edges = allEdges;
  const ghosts = new Set<string>();
  if (focus && allNodes.some((node) => !inside(node.key))) {
    const near = new Set<string>([focus]);
    for (const edge of allEdges) {
      if (edge.from === focus) near.add(edge.to);
      if (edge.to === focus) near.add(edge.from);
    }
    nodes = allNodes.filter((node) => inside(node.key) || near.has(node.key));
    for (const node of nodes) if (!inside(node.key)) ghosts.add(node.key);
    const kept = new Set(nodes.map((node) => node.key));
    edges = allEdges.filter((edge) => kept.has(edge.from) && kept.has(edge.to)
      && ((inside(edge.from) && inside(edge.to)) || edge.from === focus || edge.to === focus));
  }
  const lines = ['flowchart LR'];
  const out: DepthOutput = { text: '', details: {}, paths: {}, nodes: {}, edges: [], neighbors: {} };
  const used = new Set<string>();
  for (const node of nodes) {
    const id = foldId('d', node.key);
    const ghost = ghosts.has(node.key) || !inside(node.key);
    const tail = [node.expandable ? `${node.size} ${unit}` : '', ...(node.lines ?? [])]
      .filter(Boolean).map((line) => `<br/>${foldText(line)}`).join('');
    const cls = ghost ? 'fold_ghost' : node.cls;
    if (cls) used.add(cls);
    lines.push(`    ${id}["${foldText(node.title)}${tail}"]${cls ? `:::${cls}` : ''}`);
    out.details[id] = node.expandable ? t('t83.m2.fold.collapsed', { title: node.title, size: node.size, unit }) : node.title;
    out.nodes[id] = {
      id: node.key, title: node.title, expandable: node.expandable, ...(node.summary ? { summary: node.summary } : {}), ...node.extra,
      ...(ghost ? { ghost: { groupId: node.key, groupTitle: node.title } } : {})
    };
  }
  for (const edge of edges) {
    const from = foldId('d', edge.from);
    const to = foldId('d', edge.to);
    const text = edge.count > 1 ? `${edge.label} ×${edge.count}` : edge.label;
    lines.push(`    ${from} ${edge.arrow ?? '-->'}|"${foldText(text)}"| ${to}`);
    out.edges.push({
      from, to, evidence: edge.evidence, ...(edge.status ? { status: edge.status } : {}), ...(edge.link ? { link: edge.link } : {})
    });
    (out.neighbors[from] ??= []).push(to);
    (out.neighbors[to] ??= []).push(from);
  }
  for (const cls of used) {
    const look = FOLD_LOOK[cls];
    if (!look) continue;
    const parts = [`fill:${look.fill}`, `stroke:${look.stroke}`, 'color:#111827'];
    if (look.width) parts.push(`stroke-width:${look.width}px`);
    if (look.dash) parts.push('stroke-dasharray:4 3');
    if (cls === 'fold_ghost') parts.push('opacity:0.65');
    lines.push(`    classDef ${cls} ${parts.join(',')};`);
  }
  out.text = lines.join('\n');
  return out;
}

const NO_EVIDENCE = { path: '', line: 0, fragment: '' } as MermaidEdge['evidence'];

const codemapDepth = computed<DepthOutput | null>(() => {
  const value = map.value;
  if (!value) return null;
  const base = filteredCodemap.value ?? value.codemap;
  const tree = codemapTree();
  if (!tree) return null;
  if (!tree.nodes.length) return null;
  const groupIds = new Set(tree.nodes.map((node) => node.id));
  const params = depthParams(groupIds, openGroupId.value) ?? { level: 0, open: null };
  const modules = new Set(base.modules.map((item) => item.id));
  for (const edge of base.imports) { modules.add(edge.from); modules.add(edge.to); }
  const treeNodes = [
    ...tree.nodes.map((node) => ({ id: node.id, parent: node.parent })),
    ...[...new Set([...value.codemap.modules.map((node) => node.id), ...value.codemap.imports.flatMap(({ from, to }) => [from, to])])]
      .filter((id) => !groupIds.has(id)).map((id) => ({ id, parent: tree.groupOf(id) }))
  ];
  const parents = new Map(treeNodes.map(n => [n.id, n.parent]));
  const representatives = new Map<string,string>();
  const branch = new Set<string>();
  for (let id = params.open; id && !branch.has(id); id = parents.get(id) ?? null) branch.add(id);
  const visible = (id: string) => {
    let node = id;
    const path = new Set<string>();
    while (!path.has(node)) {
      const cached = representatives.get(node);
      if (cached) { node = cached; break; }
      path.add(node);
      const parent = parents.get(node);
      if (!parent || branch.has(parent)) break;
      node = parent;
    }
    for (const part of path) representatives.set(part, node);
    return node;
  };
  const sizes = new Map<string, number>();
  for (const id of modules) sizes.set(visible(id), (sizes.get(visible(id)) ?? 0) + 1);
  const titles = new Map(tree.nodes.map((node) => [node.id, node]));
  const moduleById = new Map(value.codemap.modules.map((item) => [item.id, item]));
  const folded = new Map<string, { from: string; to: string; count: number; evidence: MermaidEdge['evidence'] }>();
  const inside = underFn(params.open, treeNodes);
  for (const edge of value.codemap.imports) {
    if (params.open && !inside(edge.from) && !inside(edge.to)) continue;
    if (!(modules.has(edge.from) && modules.has(edge.to)) &&
        !(params.open && (modules.has(edge.from) && !inside(edge.to) || modules.has(edge.to) && !inside(edge.from)))) continue;
    const from = visible(edge.from);
    const to = visible(edge.to);
    if (from === to) continue;
    if (!sizes.has(from)) sizes.set(from, 1);
    if (!sizes.has(to)) sizes.set(to, 1);
    const entry = folded.get(`${from}>${to}`) ?? { from, to, count: 0, evidence: edge.evidence };
    entry.count += 1;
    folded.set(`${from}>${to}`, entry);
  }
  return Object.assign(foldedDiagram(
    [...sizes].map(([key, size]) => ({
      key,
      title: titles.get(key)?.title ?? moduleById.get(key)?.title ?? key,
      size,
      expandable: groupIds.has(key),
      summary: titles.get(key)?.summary ?? moduleById.get(key)?.summary
    })),
    [...folded.values()].map((edge) => ({ ...edge, label: t('t83.m2.import') })),
    t('t83.m2.unit.modules'),
    { inside: underFn(params.open, treeNodes) }
  ), { frameHierarchy: codeFrameHierarchy(treeNodes, titles, params.open) });
});

const dataflowDepth = computed<DepthOutput | null>(() => {
  const value = map.value;
  const ctx = flowCtx.value;
  if (!value || !ctx) return null;
  // Дерево групп то же, что у кодовой базы (с вложенностью объявленных групп), а не плоские группы обзора.
  const groups = codemapTree();
  const tree = groups ? [...groups.nodes.map((node) => ({ id: node.id, parent: node.parent })), ...groups.nodes.flatMap((node) => node.members.filter((member) => !groups.nodes.some((other) => other.id === member.id)).map((member) => ({ id: member.id, parent: node.id })))] : codeTree(ctx);
  // Есть дерево — потоки открываются свёрнутыми до второго уровня; плоский вид — «Все» (docs/07-maps.md, «Деревом по умолчанию»).
  if (!tree.some((node) => node.parent) && !value.dataflow.sources.some((source) => (source as { parent?: string }).parent)) return null;
  const flat = route.query['fview'] || route.query['fgroup'] || route.query['fkind'];
  const params = depthParams(new Set(tree.map((node) => node.id))) ?? (flat ? null : { level: 1, open: null });
  if (!params) return null;
  const result = foldFlows(value.dataflow.flows as FlowItem[], ctx, {
    codeLevel: params.level, sourceLevel: params.level, openCode: params.open, ...(groups ? { groupTree: groups } : {})
  });
  const groupTitles = new Map(groups ? groups.nodes.map((node) => [node.id, node.title ?? node.id]) : ctx.grouping.groups.map((group) => [group.id, group.title ?? group.id]));
  const sourceTitles = new Map(value.dataflow.sources.map((source) => [source.id, source.title ?? source.id]));
  const nodes = new Map<string, FoldNode>();
  const touch = (key: string, title: string, expandable: boolean, flows: number) => {
    const node = nodes.get(key) ?? { key, title, size: 0, expandable, ...(expandable ? { extra: { flowGroup: { type: 'code' as const, id: key.slice(2) } } } : {}) };
    node.size += flows;
    nodes.set(key, node);
  };
  for (const link of result.links) {
    touch(`c:${link.from}`, groupTitles.get(link.from) ?? link.from, groupTitles.has(link.from), link.count);
    touch(`s:${link.to}`, sourceTitles.get(link.to) ?? link.to, false, link.count);
  }
  const codeInside = underFn(params.open, tree);
  return foldedDiagram(
    [...nodes.values()],
    result.links.map((link) => ({
      from: `c:${link.from}`,
      to: `s:${link.to}`,
      count: link.count,
      label: link.direction,
      evidence: link.flows[0]?.evidence ?? NO_EVIDENCE,
      status: link.status
    })),
    t('t83.m2.unit.flows'),
    // Источники — не ветка дерева кода: призраками становятся только группы кода вне раскрытой.
    { inside: (key) => key.startsWith('s:') || codeInside(key.slice(2)) }
  );
});

const functionalDepth = computed<DepthOutput | null>(() => {
  const { capabilities: all, relations: allRelations } = functionalEffective.value;
  if (all.length <= 13 && !all.some((item) => item.parent)) return null;
  const params = depthParams(new Set(all.map((item) => item.id)), String(route.query.capgroup ?? '')) ?? { level: 0, open: null };
  const views = capabilityViews(all, allRelations, coverage.value);
  const plan = planPredicate(all, { priority: planPriority.value, horizon: planHorizon.value });
  const filter = statusFilter.value;
  const keepLeaf = filter || plan || onlyRisks.value || myZone.value
    ? (leaf: (typeof all)[number]) => {
      if (filter && !(filter === 'unrated' ? !isImplStatus(leaf.status) : leaf.status === filter)) return false;
      if (plan && !plan(leaf)) return false;
      if (onlyRisks.value && (views.get(leaf.id)?.flags.length ?? 0) === 0) return false; if (myZone.value && views.get(leaf.id)?.owner?.value !== currentUser.value.user?.login) return false;
      return true;
    }
    : null;
  const kept = boundedMapLevels(filterLeaves(all, keepLeaf), (id, title, parent) => ({ id, title, parent }));
  if (kept.length === 0) return { text: '', details: {}, paths: {}, nodes: {}, edges: [], neighbors: {} };
  const hidden = new Set(hiddenKinds.value);
  const relations = allRelations.filter((relation) => !hidden.has(relation.type));
  const explicit = String(route.query.open ?? route.query.capgroup ?? params.open ?? '');
  const open = explicit && kept.some((item) => item.id === explicit) ? explicit : null;
  const overview = overviewAt(kept, relations, open, open ? Math.max(1, params.level) : params.level);
  const treeNodes = kept.map((item) => ({ id: item.id, parent: item.parent }));
  const visible = (id: string) => visibleAt(id, treeNodes, open, open ? Math.max(1, params.level) : params.level);
  const titleOf = new Map(all.map((item) => [item.id, item.title ?? item.id]));
  const byId = new Map(all.map((item) => [item.id, item]));
  const flagsUnder = new Map<string, Set<string>>();
  for (const item of kept) {
    const set = flagsUnder.get(visible(item.id)) ?? new Set<string>();
    for (const flag of views.get(item.id)?.flags ?? []) set.add(flag);
    flagsUnder.set(visible(item.id), set);
  }
  const mode = capMode.value;
  const place = (id: string): { cls: string; text: string } => {
    const view = views.get(id);
    const status = view?.status ?? 'unrated';
    if (mode === 'coverage') {
      const level = view?.coverage?.level ?? 'none';
      return { cls: `cv_${level}`, text: COVERAGE_LABEL[level] };
    }
    if (mode === 'risks') {
      const flags = flagsUnder.get(id) ?? new Set<string>();
      const key = flags.has('cycle') ? 'red' : flags.size === 0 ? 'none' : [...flags].some((flag) => flag !== 'waits') ? 'orange' : 'yellow';
      return { cls: `rk_${key}`, text: FOLD_RISK[key] ?? key };
    }
    if (mode === 'order') {
      const key = view?.priority?.value === 'wont' ? 'skip'
        : status === 'implemented' ? 'done'
          : view && view.waiting.length > 0 ? 'wait'
            : status === 'unrated' ? 'unrated' : 'start';
      return { cls: `or_${key}`, text: FOLD_ORDER[key] ?? key };
    }
    return { cls: `st_${status}`, text: IMPL_LABEL[status] };
  };
  const nodes: FoldNode[] = overview.nodes.map((node) => {
    const item = byId.get(node.id);
    const view = views.get(node.id);
    const { cls, text } = place(node.id);
    const score = node.expandable && node.progress.total > 0 ? `${node.progress.implemented} из ${node.progress.total}` : '';
    return {
      key: node.id, title: node.title, size: node.size, expandable: node.expandable, summary: item?.summary, cls,
      lines: [score, text].filter(Boolean),
      extra: {
        capability: true,
        ...(node.expandable ? { capabilityGroup: node.id } : {}),
        ...(item?.note ? { note: item.note } : {}),
        ...(view ? { capabilityView: view } : {})
      }
    };
  });
  const edges: FoldEdge[] = overview.edges.map((edge) => ({
    from: edge.from,
    to: edge.to,
    count: edge.count,
    label: FOLD_KIND[edge.type] ?? edge.type,
    evidence: NO_EVIDENCE,
    arrow: FOLD_ARROW[edge.type] ?? '-->',
    // Клик по стрелке — исходные связи с видами и описанием, а не пустое свидетельство.
    link: {
      fromGroup: edge.from,
      toGroup: edge.to,
      fromTitle: titleOf.get(edge.from) ?? edge.from,
      toTitle: titleOf.get(edge.to) ?? edge.to,
      status: 'pending',
      cycle: edge.type === 'depends' && overview.cycle.has(edge.from) && overview.cycle.has(edge.to),
      imports: edge.members.map((member) => ({
        from: titleOf.get(member.from) ?? member.from,
        to: titleOf.get(member.to) ?? member.to,
        evidence: { path: '', line: 0, fragment: `${FOLD_KIND[member.type] ?? member.type}${member.summary ? `: ${member.summary}` : ''}` }
      }))
    }
  }));
  return foldedDiagram(nodes, edges, t('t83.m2.unit.caps'), { focus: foldFocus.value, inside: underFn(open, treeNodes) });
});

/** Данные для подсказок дробления открытой группы кодовой карты (`MapSplitHints`, T-0097). */
const splitHints = computed(() => {
  const value = map.value;
  if (!value || !openGroupId.value) return null;
  const base = filteredCodemap.value ?? value.codemap;
  const tree = groupTree(base.modules, base.imports, value.codemap.groups);
  const groupIds = new Set(tree.nodes.map((node) => node.id));
  const modules = new Set(base.modules.map((item) => item.id));
  for (const edge of base.imports) { modules.add(edge.from); modules.add(edge.to); }
  const nodes: TreeNode[] = [
    ...tree.nodes.map((node) => ({ id: node.id, parent: node.parent })),
    ...[...modules].filter((id) => !groupIds.has(id)).map((id) => ({ id, parent: tree.groupOf(id) }))
  ];
  const edges: HierarchyEdge[] = base.imports.map((edge) => ({ from: edge.from, to: edge.to, kind: 'import' }));
  return { nodes, edges };
});
/**
 * Дерево объявленных групп целиком (ADR-0027): обзор `grouping` знает только верхние группы,
 * а открыть можно и вложенную — «Все › Сервер › Ядро».
 */
// Функция, а не computed: код стоит в конце скрипта, а читают его выше — `const` там ещё не объявлен.
function codemapTree(): ReturnType<typeof groupTree> | null {
  const value = map.value;
  if (!value) return null;
  const cache = (codemapTree as unknown as { cache?: WeakMap<object, ReturnType<typeof groupTree>> }).cache ??= new WeakMap();
  let tree = cache.get(value);
  if (!tree) {
    const raw = groupTree(value.codemap.modules, value.codemap.imports, value.codemap.groups);
    const groups = new Set(raw.nodes.map(node => node.id));
    const modules = new Set([...value.codemap.modules.map(node => node.id), ...value.codemap.imports.flatMap(edge => [edge.from, edge.to])]);
    type BrowseNode = (typeof raw.nodes)[number] & { module?: true };
    const nodes = boundedMapLevels<BrowseNode>([
      ...raw.nodes,
      ...[...modules].filter(id => !groups.has(id)).map(id => ({
        id, title: id, parent: raw.groupOf(id), auto: false, members: [], module: true as const
      }))
    ], (id, title, parent) => ({ id, title, parent, auto: true, members: [] }));
    const parents = new Map(nodes.filter(node => node.module).map(node => [node.id, node.parent]));
    tree = { nodes: nodes.filter(node => !node.module), groupOf: id => parents.get(id) ?? raw.groupOf(id) };
    cache.set(value, tree);
  }
  return tree;
}

/** В адресе — вложенная объявленная группа (у верхней свой путь через `grouping`). */
function nestedGroupAsked(): boolean {
  const asked = String(route.query['group'] ?? '');
  return !!codemapTree()?.nodes.some((node) => node.id === asked);
}
const isTreeGroup = (id: string) => !!codemapTree()?.nodes.some((node) => node.id === id);
/** Модули вложенной группы на любой глубине и импорты между ними. */
function nestedScope<M extends { id: string }, I extends { from: string; to: string }>(
  codemap: { modules: M[]; imports: I[] }, groupId: string
): { modules: M[]; imports: I[] } {
  const tree = codemapTree();
  const belongs = underFn(groupId, tree?.nodes ?? []);
  const inside = new Set(codemap.modules.filter((item) => tree && belongs(tree.groupOf(item.id))).map((item) => item.id));
  return {
    modules: codemap.modules.filter((item) => inside.has(item.id)),
    imports: codemap.imports.filter((edge) => inside.has(edge.from) && inside.has(edge.to))
  };
}


type CustomMapsResponse = {
  defaultMap?: string | null;
  definitions: CustomMapDefinition[];
  problems: string[];
  maps: Record<string, CustomMapContent>;
  /** Рабочие карты с движком, заведённые в проекте (ADR-0035). */
  engines: string[];
  /** Кто завёл строку `maps.custom` (ADR-0036); `null` — неизвестно, удаляет только администратор. */
  owners?: Record<string, string | null>;
};

import type { CustomMapView as CustomMapContent } from '~~/server/lib/custom-maps';
import type { CustomMapDefinition } from '~~/server/lib/types';
const { data: customData, refresh: refreshCustom } = useFetch<CustomMapsResponse | { error: ApiFailure }>(
  () => `/api/projects/${projectId.value}/maps/custom`
);
const customMaps = computed<CustomMapsResponse>(() =>
  customData.value && !('error' in customData.value)
    ? customData.value
    : { definitions: [], problems: [], maps: {}, engines: [] }
);
function codeFrameHierarchy(
  nodes: readonly TreeNode[], titles: ReadonlyMap<string, { title: string }>, open: string | null
) {
  const inside = underFn(open, nodes);
  return nodes.map(({ id, parent }) => ({
    id: foldId('d', id), title: titles.get(id)?.title ?? id,
    ...(parent && id !== open ? { parent: foldId('d', parent) } : {}),
    ...(!inside(id) ? { external: true } : {})
  }));
}
const strategicCanvas = ref<{
  editorViewport(): { x: number; y: number; zoom: number } | undefined;
  editorPositions(): Record<string, { x: number; y: number }>;
}>();
const editorViewport = shallowRef<{ x: number; y: number; zoom: number }>();
const editorPositions = shallowRef<Record<string, { x: number; y: number }>>();
watch(functionalView, (view) => {
  if (view === 'editor') {
    editorViewport.value = strategicCanvas.value?.editorViewport();
    editorPositions.value = strategicCanvas.value?.editorPositions();
  }
});
/** Открытая пользовательская карта; null — показан встроенный вид. */
// Открытая пользовательская карта живёт в адресе (?cmap=), как и её глубина:
// ссылку на «карту, группу, уровень» можно переслать (ADR-0027).
const customShown = computed<string | null>({
  get: () => (typeof route.query['cmap'] === 'string' && route.query['cmap'] ? route.query['cmap'] : null),
  set: (value) => {
    void router.push({ query: { ...route.query, cmap: value ?? undefined, rmap: undefined, cgroup: undefined, cdepth: undefined, copen: undefined } });
  }
});
/**
 * Открытая обязательная карта без своего движка на этом экране — доменная или System Design (A-0010).
 * Живёт в адресе (?rmap=), как и пользовательская; открытие одной закрывает другую одним переходом.
 */
const requiredShown = computed<'domain' | 'sysdesign' | null>({
  get: () => (route.query['rmap'] === 'domain' || route.query['rmap'] === 'sysdesign' ? route.query['rmap'] : null),
  set: (value) => {
    void router.push({ query: { ...route.query, rmap: value ?? undefined, cmap: undefined, cgroup: undefined, cdepth: undefined, copen: undefined } });
  }
});
const customFormOpen = ref(false);
const customCurrent = computed(() => customMaps.value.definitions.find((item) => item.id === customShown.value) ?? null);
/** Над диаграммой встроенного вида открыто другое: пользовательская карта или доменная, System Design. */
const asideShown = computed(() => Boolean(customCurrent.value) || requiredShown.value !== null);
/** Четыре обязательные карты — первым рядом (A-0010, R-0140); у каждой свой вопрос. */
const requiredTabs = computed(() => [
  { key: 'functional', title: t('maps.v.functional'), active: !asideShown.value && shown.value === 'functional' },
  { key: 'domain', title: t('maps.v.domain'), active: requiredShown.value === 'domain' },
  { key: 'sysdesign', title: t('maps.v.sysdesign'), active: requiredShown.value === 'sysdesign' },
  { key: 'codemap', title: t('maps.v.codemap'), active: !asideShown.value && shown.value === 'codemap' }
]);

/** Открытая рабочая карта, которую этот человек вправе удалить (ADR-0036): создатель или администратор. */
const deletable = computed(() => {
  if (strategic) return null;
  const id = customShown.value ?? (shown.value !== 'functional' ? shown.value : null);
  const owners = customMaps.value.owners ?? {};
  if (!id || !(id in owners)) return null;
  const user = currentUser.value.user;
  // Без входа учёток нет: местный пользователь распоряжается всем (как на сервере).
  const allowed = !user || user.admin || (owners[id] !== null && owners[id] === user.login);
  return allowed ? { id, title: workingTabs.value.find((tab) => tab.value === id || tab.value === `engine:${id}`)?.label ?? id } : null;
});
const deletedNote = ref<string | null>(null);
async function deleteMap() {
  const target = deletable.value;
  if (!target || !window.confirm(t('maps.del.confirm', { title: target.title }))) return;
  const response = await $fetch<{ removed: string; file: string } | { error: ApiFailure }>(
    `/api/projects/${projectId.value}/maps/custom/${encodeURIComponent(target.id)}`,
    { method: 'DELETE', ignoreResponseError: true }
  );
  if ('error' in response) { deletedNote.value = response.error.message; return; }
  deletedNote.value = t('maps.del.done', { title: target.title, file: response.file });
  customShown.value = null;
  await refreshCustom();
}

async function onCustomCreated(definition: CustomMapDefinition) {
  await refreshCustom();
  customShown.value = definition.id;
}

// Догрузка видов (T-0112): первый вид пришёл с `data`, остальные — при переключении вкладки, и держатся в памяти.
const KIND_OF_TAB = { functional: 'functional', codemap: 'codebase', dataflow: 'flows', userflow: 'journeys' } as const;
// extraKinds объявлена выше, рядом с `map`: computed читает её раньше, чем доходит этот блок.
const loadedKinds = new Set<MapKindName>([firstKind]);

async function loadKind(kind: MapKindName, force = false) {
  if (!force && loadedKinds.has(kind)) return;
  loadedKinds.add(kind);
  // Ключ по виду, как у первого запроса: повторное открытие вкладки берёт ответ из памяти Nuxt.
  const part = await $fetch<Partial<MapResponse> | { error: ApiFailure }>(
    `/api/projects/${projectId.value}/map?kind=${kind}`,
    { ignoreResponseError: true }
  );
  if (failureOf(part)) loadedKinds.delete(kind);
  else extraKinds[kind] = part as Partial<MapResponse>;
}

async function refreshLoadedKinds() {
  await Promise.all([...loadedKinds].filter((kind) => kind !== firstKind).map((kind) => loadKind(kind, true)));
}

/** Невыгруженные виды — пустые, не `undefined`: остальной код страницы читает `map.value.codemap.modules` без проверок. */
function mergedMap(first: Partial<MapResponse> | null): MapResponse | null {
  if (!first) return null;
  const empty = emptyProjectMap();
  const parts = [first, ...Object.values(extraKinds)];
  const pick = <K extends 'codemap' | 'dataflow' | 'userflow' | 'functional'>(key: K) => parts.find((part) => part && part[key])?.[key] ?? empty[key];
  return {
    ...empty,
    codemap: pick('codemap'),
    dataflow: pick('dataflow'),
    userflow: pick('userflow'),
    functional: pick('functional'),
    from: first.from ?? [],
    unverified: first.unverified ?? 0
  } as MapResponse;
}

watch(shown, (tab) => {
  void loadKind(KIND_OF_TAB[tab]);
  // Потокам и путям нужны группы кода: из них — дерево потоков и разделы экранов (docs/07-maps.md).
  if (tab === 'dataflow' || tab === 'userflow') void loadKind('codebase');
}, { immediate: true });
// Вектор лежит в стратегической карте, а карточка вектора видна над любой вкладкой: без неё она писала бы «не записан».
if (firstKind !== 'functional') void loadKind('functional');
// Открытая вкладка исчезла из списка (например, карту ещё не завели) — первая из имеющихся.
/** Рабочие карты одним списком: шаблоны с движком и свои (ADR-0035). */
const workingTabs = computed(() => [
  ...views.value.filter((view) => view.key !== 'functional' && view.key !== 'codemap').map((view) => ({ label: view.title, value: `engine:${view.key}`, badge: view.count })),
  ...customMaps.value.definitions.map((item) => ({ label: item.title, value: item.id, badge: customMaps.value.maps[item.id]?.nodes.length ?? 0 }))
]);
watch(views, (list) => {
  const first = list[0];
  if (first && !list.some((view) => view.key === shown.value)) shown.value = first.key as typeof shown.value;
});

type Catalog = {
  maps: { id: string; title: string; kind: import('~~/server/lib/maps-v2/infrastructure/files').MapV2Revision['kind'] }[];
  canCreate: boolean;
  canEditTemplate: boolean;
};
const { data: catalog, error: catalogError, status: catalogStatus, refresh: refreshCatalog } = useFetch<Catalog>(
  () => `/api/projects/${encodeURIComponent(projectId.value)}/maps-v2`, { immediate: !strategic }
);
const modern = computed(() => !strategic && mapSource(route.query) === 'v2');
const selectedV2 = computed(() => route.query.map ?? catalog.value?.maps.find(item => item.kind === 'strategic')?.id ?? catalog.value?.maps[0]?.id);
watch(() => modern.value ? null : legacyMapTab(route.query), tab => {
  if (tab) shown.value = tab;
  if (tab === 'codemap') codeTab.value = 'graph';
});

if (!strategic) provide('mapsToolbarSize', mapControlSize);
const basicIcons: Record<string, string> = {
  functional: 'i-lucide-compass', domain: 'i-lucide-boxes', sysdesign: 'i-lucide-network', codemap: 'i-lucide-code-xml'
};
const navigation = computed(() => mapNavigation(requiredTabs.value.map(tab => tab.title), [
  ...workingTabs.value.map(item => ({
    label: item.label,
    key: item.value.startsWith('engine:') ? item.value : `custom:${item.value}`,
    modern: false,
    active: !modern.value && item.value === (customShown.value ?? (requiredShown.value ? '' : `engine:${shown.value}`)),
    to: { query: { source: 'legacy', ...(item.value.startsWith('engine:') ? { tab: item.value.slice(7) } : { cmap: item.value }) } }
  })),
  ...(catalog.value?.maps ?? []).map(item => ({
    label: item.title,
    key: `v2:${item.id}`,
    modern: true,
    active: modern.value && selectedV2.value === item.id,
    to: { query: { map: item.id } }
  }))
]));

const startOptions = computed(() => [
  ...requiredTabs.value.map(tab => ({ label: tab.title, key: `base:${tab.key}` })),
  ...navigation.value.items
]);
const startKey = computed(() => startOptions.value.find(item => item.key === customMaps.value.defaultMap)?.key ?? 'base:functional');
const savingStart = ref(false);
const startError = ref('');
async function setStart(key: string) {
  if (savingStart.value) return;
  savingStart.value = true;
  startError.value = '';
  try {
    await $fetch(`/api/projects/${encodeURIComponent(projectId.value)}/maps/default`, {
      method: 'PUT', body: { value: key === 'base:functional' ? null : key }
    });
    await refreshCustom();
  } catch {
    startError.value = 'Не удалось сохранить стартовую карту. Проверьте права и доступность карты.';
  } finally {
    savingStart.value = false;
  }
}
const startMenu = computed(() => startOptions.value.map(item => ({
  label: item.label,
  icon: item.key === startKey.value ? 'i-lucide-check' : 'i-lucide-map',
  onSelect: () => setStart(item.key)
})));
onMounted(() => {
  if (strategic) return;
  watch(() => startMapQuery(route.query, customMaps.value.defaultMap, catalog.value?.maps.map(map => map.id) ?? []), query => {
    if (query && !savingStart.value) void router.replace({ query, hash: route.hash });
  }, { immediate: true });
});
</script>

<template>
  <div :class="strategic ? 'space-y-5' : 'maps-page space-y-3'">
    <template v-if="!strategic">
      <div class="flex min-w-0 items-center gap-2">
        <nav aria-label="Карты проекта" class="map-strip flex flex-1 min-w-0 max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto overflow-y-hidden px-1 py-2">
          <UButton v-for="tab in requiredTabs" :key="tab.key" :data-required-map="tab.key" class="shrink-0 whitespace-nowrap rounded-lg" v-bind="mapButtonProps"
            :icon="basicIcons[tab.key]" :color="!modern && tab.active ? 'primary' : 'neutral'"
            :to="{ query: { source: 'legacy', ...(['domain', 'sysdesign'].includes(tab.key) ? { rmap: tab.key } : { tab: tab.key }) } }"
            :variant="!modern && tab.active ? 'solid' : 'soft'">{{ tab.title }}</UButton>
          <UDropdownMenu v-if="navigation.collapsed" :items="navigation.items" :content="{ align: 'end' }">
            <UButton v-bind="mapButtonProps" class="shrink-0 whitespace-nowrap rounded-lg" trailing-icon="i-lucide-chevron-down"
              :variant="navigation.selected ? 'solid' : 'outline'">
              Ещё {{ navigation.items.length }}
              <span v-if="navigation.selected" class="max-w-56 truncate">· {{ navigation.selected }}</span>
            </UButton>
          </UDropdownMenu>
          <template v-else>
            <UButton v-for="item in navigation.items" :key="JSON.stringify(item.to.query)" class="shrink-0 whitespace-nowrap rounded-lg" v-bind="mapButtonProps"
              :color="item.active ? 'primary' : 'neutral'" :to="item.to" :variant="item.active ? 'solid' : 'ghost'">{{ item.label }}</UButton>
          </template>
        </nav>
        <UDropdownMenu v-if="allowed('team').allowed && customData && !('error' in customData)" :items="startMenu" :content="{ align: 'end' }">
          <UButton v-bind="mapButtonProps" color="neutral" variant="outline" icon="i-lucide-house" class="shrink-0"
            :loading="savingStart" aria-label="Стартовая карта проекта" title="Стартовая карта проекта">
            <span class="hidden lg:inline">Стартовая карта</span>
          </UButton>
        </UDropdownMenu>
      </div>
      <p v-if="startError" role="alert" class="text-sm text-error">{{ startError }}</p>
      <p v-if="catalogError" role="alert">Не удалось загрузить карты V2. <UButton variant="link" @click="refreshCatalog()">Повторить</UButton></p>
    </template>
    <p v-if="!strategic && catalogStatus === 'pending' && !catalog">Загрузка карт…</p>
    <MapsV2Workspace v-if="!strategic && catalog" :key="projectId" :modern="modern" :catalog="catalog" :refresh="refreshCatalog" />
    <template v-if="!modern && (strategic || catalog || catalogStatus !== 'pending')">
    <ProjectFailure v-if="failure" :failure="failure" />

    <template v-else>
      <div class="flex flex-wrap items-center gap-3">

        <p v-if="map" class="text-sm text-muted">
          {{ t('t83.m2.m.byMaps', { maps: tn('t83.m2.pl.mapsOf', map.from.length) }) }}
        </p>
        <UBadge v-if="map && map.unverified > 0" color="error" variant="subtle" class="ml-auto">
          {{ t('maps.unverified', { n: map.unverified }) }}
        </UBadge>
        <UButton
          :class="map && map.unverified > 0 ? '' : 'ml-auto'"
          size="sm"
          variant="outline"
          color="neutral"
          icon="i-lucide-refresh-cw"
          :loading="status === 'pending'"
          @click="refresh()"
        >
          {{ t('maps.reload') }}
        </UButton>
      </div>

      <!-- Вектор — над списками карт и описью: это якорь всего проекта, а не подробность одной вкладки. -->
      <VisionCard
        v-if="map"
        :project-id="projectId"
        :vision="map.functional.vision"
        @changed="() => refresh()"
      />

      <!-- Записи карт (R-0146): ждущие наверху с «Подтвердить» и разницей сбоку, остальное — в свёрнутом архиве. -->
      <MapRecordsCard
        v-if="mapRecords.pending.length || mapRecords.archive.length || courseCount"
        :project-id="projectId"
        :pending="mapRecords.pending"
        :archive="mapRecords.archive"
        :course="courseCount"
        :roles="index?.project.roles ?? []"
        @changed="onMapRecordsChanged"
      />


      <PromptPanel
        v-if="!strategic"
        :project-id="projectId"
        kind="maps"
        :label="t('maps.updateLabel')"
        :hint="t('maps.draftHint')"
        @answered="onAnswer"
      >
        <template #answer="{ answer, contextTokens }">
          <div class="mb-3 flex flex-wrap items-center gap-3">
            <UButton size="sm" :loading="saving" @click="saveDraft(fixed?.answer ?? answer, fixed?.contextTokens ?? contextTokens)">
              {{ t('maps.saveDraft') }}
            </UButton>

            <!-- Разбор сорока файлов не выбрасывается из-за лишнего ключа. -->
            <UButton
              v-if="draftFailure && !fixing"
              size="sm"
              variant="soft"
              icon="i-lucide-wand-sparkles"
              @click="askToFix(fixed?.answer ?? answer)"
            >
              {{ t('maps.askFix') }}
            </UButton>
            <NuxtLink
              v-if="draftId"
              :to="`/projects/${projectId}/records/${draftId}`"
              class="text-sm hover:underline"
            >{{ t('maps.draftCreated', { id: draftId }) }}</NuxtLink>
            <UButton
              v-if="draftId && !taskId"
              size="sm"
              variant="soft"
              icon="i-lucide-list-plus"
              :loading="creatingTask"
              @click="createImplementingTask"
            >
              {{ t('maps.makeTask') }}
            </UButton>
            <NuxtLink
              v-if="taskId"
              :to="`/projects/${projectId}/records/${taskId}`"
              class="text-sm hover:underline"
            >{{ t('maps.taskCreated', { id: taskId }) }}</NuxtLink>
            <UAlert
              v-if="draftFailure"
              color="error"
              variant="subtle"
              :title="draftFailure.message"
              :description="problems.join(' ')"
            />
          </div>

          <ModelProgress
            class="mb-3"
            :running="fixing"
            :elapsed="elapsed"
            :outcome="outcome"
            @cancel="cancel"
          />
          <ModelLog class="mb-3" :lines="log" :running="fixing" />

          <div v-if="fixed" class="mb-3">
            <p class="mb-2 text-sm text-muted">{{ t('maps.fixed') }}</p>
            <pre class="max-h-72 overflow-auto rounded bg-elevated p-3 text-xs whitespace-pre-wrap">{{ fixed.answer }}</pre>
          </div>
        </template>
      </PromptPanel>

      <p class="text-sm text-muted">
        {{ t('t83.maps.1') }}

      </p>

      <UAlert v-if="!strategic && catalog && !catalogError" color="info" variant="subtle"
        title="Для работы с предложениями V2 обновите карты до версии 2"
        description="Попросите LLM помочь с переносом. Текущую карту можно продолжать использовать." />
      <div v-if="!strategic" class="flex flex-wrap items-center gap-3">
        <UButton class="shrink-0" icon="i-lucide-plus" size="sm" variant="soft" label="Создать в прежнем формате" @click="customFormOpen = true" />
        <UButton v-if="deletable" class="shrink-0" icon="i-lucide-trash-2" size="sm" color="error" variant="ghost" :label="t('maps.del.button')" @click="deleteMap" />
      </div>
      <p v-for="problem in customMaps.problems" :key="problem" class="text-sm text-warning">{{ problem }}</p>
      <p v-if="deletedNote && !strategic" class="text-sm text-muted">{{ deletedNote }}</p>
      <p v-if="!strategic && customData && !views.length && !customMaps.definitions.length" class="rounded-lg border border-dashed border-default p-6 text-center text-sm text-muted">{{ t('maps.noWorking') }}</p>
      <CustomMapForm v-if="!strategic" v-model:open="customFormOpen" :project-id="projectId" :engines="customMaps.engines" @created="onCustomCreated" />
      <MapAgentInstructions :project-id="projectId"
        :map="customCurrent ? 'custom:' + customCurrent.id : requiredShown || shown" />
      <!-- Строка намерения (ADR-0037) — над стратегической картой, и на «Картах», и на «Стратегии». -->
      <StrategyIntent
        v-if="map && !asideShown && shown === 'functional'"
        :project-id="projectId"
        :contours="map.functional.capabilities.filter((item) => !item.parent).map((item) => ({ id: item.id, title: item.title }))"
        @created="() => refresh()"
      />
      <!-- Короткая форма (R-0147): маленькому проекту хватает «откуда, куда, зачем». -->
      <StrategyShortForm
        v-if="map && !asideShown && shown === 'functional' && map.functional.capabilities.length === 0"
        :project-id="projectId"
        @saved="onMapRecordsChanged"
      />
      <ResearchMapPanel v-if="customCurrent?.notation === 'research'" :key="projectId" :project-id="projectId" />
      <CustomMapView
        v-else-if="customCurrent"
        :project-id="projectId"
        :definition="customCurrent"
        :nodes="customMaps.maps[customCurrent.id]?.nodes ?? []"
        :relations="customMaps.maps[customCurrent.id]?.relations ?? []"
        @changed="refreshCustom"
      />
      <DomainMapPanel v-if="!strategic && requiredShown === 'domain'" :project-id="projectId" />
      <template v-if="!asideShown && shown === 'codemap'">
        <div class="flex gap-1">
          <UButton v-for="tab in (['graph', 'inventory'] as const)" :key="tab" color="neutral" size="sm"
            :variant="tab === codeTab ? 'solid' : 'outline'" :aria-pressed="tab === codeTab" @click="codeTab = tab">
            {{ t(tab === 'inventory' ? 'maps.codeInventory' : 'maps.graph') }}
          </UButton>
        </div>
        <MapInventory v-if="codeTab === 'inventory'" :project-id="projectId" @changed="() => refresh()" />
      </template>
      <SystemDesignPanel v-if="!strategic && requiredShown === 'sysdesign'" :key="projectId" :project-id="projectId" />

      <div
        v-if="map && map.from.length === 0 && !(shown === 'codemap' && codeTab === 'inventory')"
        v-show="!asideShown"
        class="rounded-lg border border-dashed border-default p-8 text-center text-sm text-muted"
      >
        <!-- Пусто — тоже ответ, и он обязан назвать причину (docs/04-ui.md). -->
        <template v-if="aside.superseded.length || aside.drafts.length">
          <p class="font-medium text-default">
            {{ t('t83.maps.2') }}
          </p>
          <p v-if="aside.superseded.length" class="mt-2">
            {{ tn('t83.m2.pl.supersededMaps', aside.superseded.length) }}
            <span class="font-mono">{{ aside.superseded.map((record) => record.id).join(", ") }}</span>{{ t('t83.maps.3') }}


          </p>
          <p v-if="aside.drafts.length" class="mt-2">
            {{ tn('t83.m2.pl.draftMaps', aside.drafts.length) }}
            <span class="font-mono">{{ aside.drafts.map((record) => record.id).join(", ") }}</span>.
          </p>
        </template>

        <template v-else>
          {{ t('t83.maps.4') }}
          <code>map</code> {{ t('t83.maps.5') }} <code>docs/prompts/</code>.
        </template>
      </div>

      <template v-else-if="map && !(shown === 'codemap' && codeTab === 'inventory')">
        <!-- Подвкладка на вид карты: у каждой свой смысл (вопрос, на который
             она отвечает), а не просто разные данные под одной кнопкой. -->

        <!-- Общий контейнер диаграммы и карточки узла: на весь экран
             разворачивается он, а не сама диаграмма, — иначе карточка (портал
             рядом) из фуллскрина не видна (docs/04-ui.md, «Карты»). -->
        <div v-if="!asideShown" ref="stage" class="[&:fullscreen]:overflow-auto [&:fullscreen]:bg-default [&:fullscreen]:p-4">
          <UCard v-if="current">
            <template #header>
              <div class="flex flex-wrap items-center gap-3">
                <div>
                  <h2 class="font-medium">{{ current.title }}</h2>
                  <p class="text-sm text-muted">{{ current.question }}</p>
                </div>
                <!-- У функциональной карты свой переключатель режима — дерево или тот же mermaid-граф, что у остальных видов. -->
                <UTabs
                  v-if="current.key === 'functional'"
                  v-model="functionalView"
                  class="ml-auto w-64"
                  size="xs"
                  :items="[{ label: t('maps.graph'), value: 'graph' }, { label: t('maps.tree'), value: 'tree' }, ...(allowed('edit_draft').allowed ? [{ label: t('maps.editor.tab'), value: 'editor' }] : [])]"
                />
                <template v-else>
                  <!-- Группы или все модули разом — у кодовой базы (docs/04-ui.md, «Группы кодовой карты»). -->
                  <div v-if="hasGroupSwitch && shown === 'dataflow'" class="ml-auto flex gap-1">
                    <UButton
                      size="xs"
                      :variant="allShown ? 'outline' : 'solid'"
                      color="neutral"
                      icon="i-lucide-boxes"
                      @click="showFlowGroups"
                    >
                      {{ t('maps.groups') }}
                    </UButton>
                    <UButton
                      size="xs"
                      :variant="allShown ? 'solid' : 'outline'"
                      color="neutral"
                      icon="i-lucide-network"
                      @click="showAllFlows"
                    >
                      {{ t('maps.allFlows') }}
                    </UButton>
                  </div>

                </template>
                <!-- Число уже видно бейджем на вкладке — здесь дублировать незачем. -->
                <UButton
                  v-if="current.text && (current.key !== 'functional' || functionalView === 'graph')"
                  size="sm"
                  variant="ghost"
                  color="neutral"
                  icon="i-lucide-copy"
                  @click="copySource"
                >
                  {{ copied ? t('maps.copied') : t('maps.copyMermaid') }}
                </UButton>
              </div>
            </template>

            <template v-if="shown === 'dataflow' && flowMode === 'groups'">
              <p class="mb-3 text-sm text-muted">
                {{ t('t83.maps.6') }}

              </p>
            </template>

            <template v-if="shown === 'dataflow' && (flowMode === 'code' || flowMode === 'kind')">
              <div class="mb-3 space-y-1 text-sm">
                <p class="flex flex-wrap items-center gap-1">
                  <UButton size="xs" variant="link" color="neutral" icon="i-lucide-chevron-left" @click="showFlowGroups">
                    {{ t('maps.allGroups') }}
                  </UButton>
                  <span class="text-muted">›</span>
                  <span class="font-medium">{{ flowMode === 'code' ? flowGroupTitle : flowKindLabel }}</span>
                  <span class="text-muted">
                    · {{ flowMode === 'code' ? t('maps.codeGroup') : t('maps.sourceKind') }},
                    {{ tn('t83.m2.pl.source', flowScopeValue?.sources.length ?? 0) }}
                  </span>
                </p>
                <p v-if="flowMode === 'code'" class="text-xs text-muted">
                  {{ t('t83.maps.7') }}
                </p>
              </div>
            </template>

            <template v-if="shown === 'codemap' && codemapMode === 'groups'">
              <p class="mb-3 text-sm text-muted">
                {{ t('t83.maps.8') }}

              </p>
            </template>

            <template v-if="shown === 'codemap' && codemapMode === 'group' && openGroupInfo">
              <div class="mb-3 space-y-1 text-sm">
                <p class="flex flex-wrap items-center gap-1">
                  <span class="font-medium">{{ openGroupInfo.title }}</span>
                  <UBadge v-if="openGroupInfo.auto" size="xs" color="neutral" variant="subtle">{{ t('maps.auto') }}</UBadge>
                  <span class="text-muted">· {{ tn('t83.m2.pl.module', openGroupInfo.moduleCount) }}</span>
                </p>
                <p v-if="openGroupInfo.dependsOn.length || openGroupInfo.usedBy.length" class="flex flex-wrap items-center gap-x-1 text-xs text-muted">
                  <template v-if="openGroupInfo.dependsOn.length">
                    {{ t('maps.dependsOn') }}
                    <button
                      v-for="item in openGroupInfo.dependsOn"
                      :key="item.groupId"
                      type="button"
                      class="mr-1 text-default hover:underline"
                      @click="enterGroup(item.groupId)"
                    >{{ item.title }}</button>
                  </template>
                  <template v-if="openGroupInfo.usedBy.length">
                    · {{ t('maps.usedBy') }}
                    <button
                      v-for="item in openGroupInfo.usedBy"
                      :key="item.groupId"
                      type="button"
                      class="mr-1 text-default hover:underline"
                      @click="enterGroup(item.groupId)"
                    >{{ item.title }}</button>
                  </template>
                </p>
                <p class="text-xs text-muted">
                  {{ t('t83.maps.9') }}
                </p>
                <MapSplitHints
                  v-if="splitHints"
                  :group-id="openGroupId"
                  :nodes="splitHints.nodes"
                  :edges="splitHints.edges"
                />
              </div>
            </template>

            <!-- Аудит архитектуры — мнение модели о том, чего граф импортов не видит; ничего не пишет (docs/07-maps.md). -->
            <PromptPanel
              v-if="shown === 'codemap' && map.codemap.modules.length > 0 && architecture?.enabled"
              class="mb-3"
              :project-id="projectId"
              kind="architecture"
              :label="t('maps.audit')"
              :hint="t('maps.auditHint')"
            >
              <template #answer="{ answer }">
                <ArchitectureAudit :project-id="projectId" :answer="answer" />
              </template>
            </PromptPanel>

            <!-- Модель предлагает границы, человек их утверждает (docs/07-maps.md, «Группы: уровень над модулями»). -->
            <PromptPanel
              v-if="shown === 'codemap' && map.codemap.modules.length > 0"
              class="mb-3"
              :project-id="projectId"
              kind="groups"
              :label="t('maps.groupModules')"
              :hint="t('maps.mapDraftHint')"
              @answered="onAnswer"
            >
              <template #answer="{ answer, contextTokens }">
                <div class="mb-3 flex flex-wrap items-center gap-3">
                  <UButton size="sm" :loading="saving" @click="saveDraft(answer, contextTokens, t('maps.moduleGroups'))">{{ t('maps.saveDraft') }}</UButton>
                  <NuxtLink
                    v-if="draftId"
                    :to="`/projects/${projectId}/records/${draftId}`"
                    class="text-sm hover:underline"
                  >{{ t('maps.draftGroups', { id: draftId }) }}</NuxtLink>
                  <UAlert
                    v-if="draftFailure"
                    color="error"
                    variant="subtle"
                    :title="draftFailure.message"
                    :description="problems.join(' ')"
                  />
                </div>
              </template>
            </PromptPanel>

            <!-- Слои — только у кодовой базы: у остальных видов узел не несёт слоя. На обзоре групп их нет. -->
            <template v-if="shown === 'codemap' && codemapMode !== 'groups' && allLayers.length > 1">
              <p v-if="isLargeCodemap && hiddenLayers.size > 0" class="mb-2 text-sm text-muted">
                {{ codemapMode === 'group' ? t('maps.bigGroup') : t('maps.bigCodebase') }} {{ t('t83.m2.m.codemapHint', { n: scopeCodemap?.modules.length ?? 0 }) }}

              </p>
              <div class="mb-3 flex flex-wrap gap-1">
                <UButton
                  v-for="layer in allLayers"
                  :key="layer"
                  size="xs"
                  :color="hiddenLayers.has(layer) ? 'neutral' : 'primary'"
                  :variant="hiddenLayers.has(layer) ? 'outline' : 'subtle'"
                  @click="toggleLayer(layer)"
                >
                  {{ layer }}
                </UButton>
              </div>
            </template>

            <template v-if="shown === 'functional'">
              <PromptPanel
                class="mb-3"
                :project-id="projectId"
                kind="functional-check"
                :label="t('maps.checkCode')"
                :hint="t('maps.checkHint')"
              >
                <template #answer="{ answer }">
                  <FunctionalCheck
                    :project-id="projectId"
                    :answer="answer"
                    @apply="applyChecks"
                  />
                </template>
              </PromptPanel>

              <PromptPanel
                class="mb-3"
                :project-id="projectId"
                kind="relations"
                :label="t('maps.suggestLinks')"
                :hint="t('maps.linksHint')"
                :disabled="map.functional.capabilities.length < 2"
                :disabled-reason="t('maps.nothingToLink')"
              >
                <template #answer="{ answer }">
                  <FunctionalRelations
                    :project-id="projectId"
                    :answer="answer"
                    :titles="capabilityTitles"
                    @apply="applyRelations"
                  />
                </template>
              </PromptPanel>

              <CourseHistory :project-id="projectId" :history="map.functional.history" />

              <FunctionalSummary
                v-if="functionalProgress.total > 0"
                v-model:filter="statusFilter"
                :progress="functionalProgress"
              />

              <FunctionalNext
                :capabilities="functionalEffective.capabilities"
                :relations="functionalEffective.relations"
                @select="selectCapability"
                @show-unrated="statusFilter = 'unrated'"
              />

              <!-- Всегда на месте: в режиме «Граф» прячется само дерево, а полосы сохранения остаются. -->
              <FunctionalTree
                v-model:marks="marks"
                :tree-hidden="functionalView !== 'tree'"
                v-model:relation-marks="relationMarks"
                :project-id="projectId"
                :capabilities="functionalEffective.capabilities"
                :saved="map.functional.capabilities"
                :relations="functionalEffective.relations"
                :saved-relations="map.functional.relations"
                :coverage="coverage"
                :filter="statusFilter"
                @select="(value) => (selection = value)"
                @changed="() => refresh()"
              />
              <!-- Редактор мышью (R-0144): Vue Flow только в браузере. -->
              <ClientOnly v-if="functionalView === 'editor' && allowed('edit_draft').allowed">
                <MapNotation template="strategic" />
                <MapFlowEditor
                  :project-id="projectId"
                  :initial-viewport="editorViewport"
                  :initial-positions="editorPositions"
                  :capabilities="map.functional.capabilities"
                  :relations="map.functional.relations"
                  @saved="onMapRecordsChanged"
                />
              </ClientOnly>
              <template v-if="functionalView === 'graph'">
                <FunctionalGraphBar
                  v-if="map.functional.capabilities.length"
                  v-model:mode="capModeModel"
                  v-model:hidden-kinds="hiddenKinds"
                  v-model:priority="planPriority"
                  v-model:horizon="planHorizon"
                  v-model:only-risks="onlyRisks"
                  :level="capLevel"
                  :can-switch="false"
                  group-title=""
                  :has-coverage="!!coverage"
                  :kind-counts="kindCounts"
                />
                <FunctionalLegendBar v-if="current.legend" :legend="current.legend" />
                <UCheckbox v-if="currentUser.user && map.functional.capabilities.length" v-model="myZone" :label="t('maps.myZone')" />
                <p v-if="!current.text" class="text-sm text-muted">
                  {{ map.functional.capabilities.length ? t('maps.noMatch') : t('maps.notDescribed') }}
                </p>
                <template v-else>
                  <!-- Легенда — полоса над схемой (FunctionalLegendBar), вне холста. -->
                  <ProjectedMapGraph
                    ref="strategicCanvas"
                    :graph="current" template="strategic" map-id="strategy" :view-id="`strategy:${capGroupId ?? ''}`" :frame-title="capGroupTitle || undefined"
                    @select="onNodeClick" @open="onNodeDblClick"
                    @clear="onBackgroundClick" @relation="onEdgeClick"
                  >
                    <template #navigation><MapDepthBar standard kind="functional" :tree="boundedMapLevels(functionalEffective.capabilities, (id, title, parent) => ({ id, title, parent }))" /></template>
                  </ProjectedMapGraph>
                </template>
              </template>
            </template>

            <template v-else>
              <!-- Легенда — полоса над схемой, вне холста (docs/04-ui.md, «Легенда кодовой базы, потоков и путей»). -->
              <UButton
                v-if="shown === 'userflow' && map.userflow.calls.length"
                size="xs"
                variant="soft"
                color="neutral"
                class="mb-2"
                :icon="route.query['calls'] === '1' ? 'i-lucide-eye-off' : 'i-lucide-eye'"
                @click="router.push({ query: { ...route.query, calls: route.query['calls'] === '1' ? undefined : '1' } })"
              >
                {{ t(route.query['calls'] === '1' ? 'maps.callsHide' : 'maps.callsShow', { n: map.userflow.calls.length }) }}
              </UButton>
              <MapDepthBar v-if="shown === 'dataflow'" kind="dataflow" :modules="map.codemap.modules" :imports="map.codemap.imports" :groups="map.codemap.groups" />
              <ArchitectureNote v-if="shown === 'codemap'" :project-id="projectId" :report="architecture" />
              <MapDepthBar v-if="shown === 'userflow'" kind="userflow" />
              <MapLegendBar v-if="current.mapLegend" :items="current.mapLegend" />
              <p v-if="!current.text" class="text-sm text-muted">
                {{ t('maps.notDescribed') }}
              </p>

              <!-- Ключ — область (все / группы / одна группа): другая область — новый вид, а выбор модуля внутри
                   области перерисовывает диаграмму, не сбрасывая масштаб. -->
              <ProjectedMapGraph v-else
                    :graph="current" template="codebase" :map-id="shown" :view-id="`${shown}:${scopeKey}:${flowScopeKey}`" :frame-title="openGroupInfo?.title"
                    @select="onNodeClick" @open="onNodeDblClick"
                    @clear="onBackgroundClick" @relation="onEdgeClick"
                  >
                    <template v-if="shown === 'codemap'" #navigation>
                      <MapDepthBar standard kind="codemap" :tree="codemapTree()?.nodes ?? []" />
                    </template>
                  </ProjectedMapGraph>
            </template>
          </UCard>

          <MapInspector
            :project-id="projectId"
            :selection="selection"
            :capability-titles="capabilityTitles"
            :cross-level="crossLevel"
            :map-backlinks="mapBacklinks"
            :capability-map-links="capabilityMapLinks"
            :capability-contracts="capabilityContracts"
            :impact-on="impactOn"
            :to="staged ? stage : null"
            @impact="impactOn = !impactOn"
            @unrelate="removeRelation"
            @close="onBackgroundClick"
            @open-group="openGroupFromCard"
            @open-flow="enterFlow"
          />
        </div>
      </template>
    </template>
    </template>
  </div>
</template>

<style scoped>
.maps-page :deep(form h2),
.maps-page :deep(form h3) {
  font-size: var(--ds-font-body);
  line-height: var(--ds-line-body);
  font-weight: var(--ds-weight-title);
}

.maps-page :deep(.map-summary) {
  cursor: pointer;
  padding: var(--ds-space-xs) var(--ds-space-sm);
  border-radius: var(--ds-radius-sm);
  font-size: var(--ds-font-caption);
  line-height: calc(var(--ds-space-md) + var(--ds-space-sm));
  font-weight: var(--ds-weight-lead);
}
.maps-page :deep(.map-summary:hover) { background: var(--ui-bg-elevated); }

.map-strip {
  scrollbar-color: var(--ui-text-muted) transparent;
  scrollbar-width: thin;
}

@supports selector(::-webkit-scrollbar) {
  .map-strip {
    scrollbar-color: auto;
    scrollbar-width: auto;
  }
  .map-strip::-webkit-scrollbar { height: 0.25rem; width: 0; }
  .map-strip::-webkit-scrollbar-button,
  .map-strip::-webkit-scrollbar-corner { display: none; }
  .map-strip::-webkit-scrollbar-track { background: transparent; }
  .map-strip::-webkit-scrollbar-thumb {
    background: var(--ui-text-muted);
    border-radius: 1rem;
  }
}
</style>
