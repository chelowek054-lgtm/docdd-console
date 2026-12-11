<script setup lang="ts">
import type { readMapV2Slice } from '~~/server/lib/maps-v2/application/read-slice';
import type { MapV2Revision } from '~~/server/lib/maps-v2/infrastructure/files';
import type { MapV2Proposal } from '~~/server/lib/maps-v2/application/proposals';
import { MAP_V2_CHANGE_LABEL, mapsV2Diff } from '~/utils/maps-v2-diff';

type Slice = NonNullable<ReturnType<typeof readMapV2Slice>>;
interface Entry { id: string; title: string; kind: string }
const route = useRoute();
const base = computed(() => `/api/projects/${encodeURIComponent(String(route.params.id))}/maps-v2`);
const { data: index, status: listStatus, error: listError, refresh } = useFetch<{ maps: Entry[]; canCreate: boolean; canEditTemplate: boolean }>(base);
const { data: queue, refresh: refreshQueue } = useFetch<{ proposals: { proposal: MapV2Proposal; before: MapV2Revision | null; stale: boolean }[] }>(
  () => `${base.value}/proposals`
);
const shownReview = shallowRef<NonNullable<typeof queue.value>['proposals'][number]>();
const reviewLayoutScope = computed(() => {
  const item = shownReview.value;
  if (item?.proposal.operation !== 'publish-layout') return undefined;
  return Object.entries(item.proposal.draft.layout ?? {}).find(([scope, positions]) =>
    JSON.stringify(positions) !== JSON.stringify(item.before?.layout?.[scope]))?.[0];
});
const reviewChanges = computed(() => {
  const item = shownReview.value;
  if (!item) return [];
  const after = item.proposal.operation === 'delete' ? { nodes: [], edges: [] } : item.proposal.draft.graph;
  const diff = mapsV2Diff(item.before?.graph, after);
  return [
    ...[...diff.nodes].map(([id, change]) => ({ key: `node:${id}`, label: `${MAP_V2_CHANGE_LABEL[change]} · узел ${id}` })),
    ...[...diff.edges].map(([id, change]) => ({ key: `edge:${id}`, label: `${MAP_V2_CHANGE_LABEL[change]} · связь ${id}` }))
  ];
});
const editor = shallowRef<InstanceType<typeof MapsV2Editor>['$props']['initial']>();
const fullyOpen = ref(false);
const presentation = shallowRef<MapV2Revision>();
const actionMessage = ref('');
const accepting = ref(false);
const active = computed(() => {
  const maps = index.value?.maps ?? [];
  return maps.find(map => map.id === route.query.map) ?? maps.find(map => map.kind === 'strategic') ?? maps[0];
});
const group = computed(() => typeof route.query.group === 'string' ? route.query.group : undefined);
const slice = shallowRef<Slice>();
const activeLayout = shallowRef<MapV2Revision['layout']>();
const activeTemplate = shallowRef<MapV2Revision['template']>();
const templateEditor = shallowRef<MapV2Revision>();
const layoutScope = computed(() => group.value ? `group:${group.value}` : 'root');
const connectivity = shallowRef<{ code: string; id?: string; message: string }[]>([]);
const selected = ref('');
const loading = ref(false);
const mounted = ref(false);
onMounted(() => { mounted.value = true });
const error = ref('');
const detail = computed(() => [...(slice.value?.nodes ?? []), ...(slice.value?.outside ?? [])].find(node => node.id === selected.value));
async function loadFull() {
  const map = active.value;
  if (!map) return;
  try {
    const result = await $fetch<{ map: Omit<MapV2Revision, 'graph'>; graph: MapV2Revision['graph'] }>(
      `${base.value}/${encodeURIComponent(map.id)}`, { query: { view: 'full' } });
    if (active.value?.id !== map.id) return;
    return { ...result.map, graph: result.graph };
  } catch {
    actionMessage.value = 'Не удалось прочитать полную карту.';
  }
}
async function edit() {
  const record = await loadFull();
  if (record) editor.value = { ...record, expected: record.revision, nodes: [...record.graph.nodes], edges: [...record.graph.edges] };
}
async function full() {
  presentation.value = await loadFull();
  fullyOpen.value = Boolean(presentation.value);
}
async function accept() {
  const item = shownReview.value;
  if (!item || item.stale || accepting.value) return;
  accepting.value = true;
  try {
    await $fetch(`${base.value}/proposals`, {
      method: 'POST', body: { action: 'accept', id: item.proposal.id, viewedProposal: item.proposal.id }
    });
    shownReview.value = undefined;
    await Promise.all([refresh(), refreshQueue()]);
  } catch {
    actionMessage.value = 'Не удалось подтвердить предложение. Проверьте права и ревизию.';
  } finally { accepting.value = false; }
}
function fullSlice(graph: MapV2Revision['graph']): Slice {
  return {
    trail: [], outside: [], nodes: graph.nodes.map(node => ({ ...node, expandable: false })),
    edges: graph.edges.map(edge => ({ from: edge.from, to: edge.to, type: edge.type, members: [edge] }))
  };
}
function reviewSlice(side: 'before' | 'after'): Slice {
  const item = shownReview.value;
  const before = item?.before?.graph;
  const empty = { nodes: [], edges: [] };
  const after = item?.proposal.operation === 'delete' ? empty : item?.proposal.draft.graph ?? empty;
  const diff = mapsV2Diff(before, after);
  const slice = fullSlice(side === 'before' ? before ?? empty : after);
  return {
    ...slice,
    nodes: slice.nodes.map(node => {
      const change = diff.nodes.get(node.id);
      return change ? { ...node, title: `${MAP_V2_CHANGE_LABEL[change]} · ${node.title}` } : node;
    }),
    edges: slice.edges.map(line => ({
      ...line,
      members: line.members.map(edge => {
        const change = diff.edges.get(edge.id);
        return change ? { ...edge, description: [MAP_V2_CHANGE_LABEL[change], edge.description].filter(Boolean).join(' · ') } : edge;
      })
    }))
  };
}

watch([mounted, base, active, group], async ([ready, url, map, scope], _, onCleanup) => {
  if (!ready) return;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  slice.value = undefined;
  activeLayout.value = undefined;
  activeTemplate.value = undefined;
  templateEditor.value = undefined;
  connectivity.value = [];
  fullyOpen.value = false;
  editor.value = undefined;
  selected.value = '';
  error.value = '';
  loading.value = Boolean(map);
  if (!map) return;
  try {
    const response = await $fetch<{ map: Pick<MapV2Revision, 'layout' | 'template'>; slice: Slice; findings?: typeof connectivity.value }>(`${url}/${encodeURIComponent(map.id)}`, { query: { group: scope }, signal: controller.signal });
    if (!controller.signal.aborted) {
      slice.value = response.slice;
      activeLayout.value = response.map.layout;
      activeTemplate.value = response.map.template;
      connectivity.value = response.findings ?? [];
    }
  } catch {
    if (!controller.signal.aborted) error.value = 'Не удалось прочитать карту или группу.';
  } finally {
    if (!controller.signal.aborted) loading.value = false;
  }
}, { immediate: true });
</script>

<template>
  <section class="space-y-4">
    <h1 class="text-xl font-semibold">Карты V2</h1>
    <div class="flex flex-wrap gap-2">
      <UButton v-if="index?.canCreate" @click="editor = { id: '', title: '', kind: 'custom', childLimit: 13, expected: null, nodes: [], edges: [] }">Новая карта</UButton>
      <UButton v-if="active" :disabled="!slice" variant="soft" @click="edit">Редактировать</UButton>
      <UButton v-if="active && index?.canEditTemplate" :disabled="!slice" variant="soft" @click="async () => { templateEditor = await loadFull() }">Редактировать шаблон</UButton>
      <UButton v-if="active && !fullyOpen" :disabled="!slice" variant="soft" @click="full">Показать всю карту</UButton>
      <UButton v-if="fullyOpen" variant="soft" @click="fullyOpen = false">Вернуться к уровню</UButton>
    </div>
    <p v-if="actionMessage" role="status">{{ actionMessage }}</p>
    <MapsV2TemplateEditor v-if="templateEditor" :key="templateEditor.id" :base="base" :map="templateEditor"
      @close="templateEditor = undefined" @saved="templateEditor = undefined; refresh()" />
    <MapsV2Editor v-if="editor" :key="editor.id" :base="base" :initial="editor" :group="editor.expected === null ? undefined : group" :positions="activeLayout?.[layoutScope]"
      :notation="editor.expected === null ? undefined : activeTemplate"
      @cancel="editor = undefined" @saved="refresh(); refreshQueue()" />
    <section v-if="queue?.proposals.length" class="space-y-2">
      <h2 class="font-medium">Карты на подтверждение</h2>
      <UButton v-for="item in queue.proposals" :key="item.proposal.id" :disabled="!mounted" variant="soft" @click="shownReview = item">
        Просмотреть изменения · {{ item.proposal.draft.title }}
      </UButton>
    </section>
    <UModal :open="!!shownReview" title="Было / Стало" :ui="{ content: 'sm:max-w-7xl' }" @update:open="shownReview = undefined">
      <template #body>
        <div v-if="shownReview" class="grid gap-4 lg:grid-cols-2">
          <div>
            <h2>Было</h2>
            <MapsV2Canvas v-if="shownReview.before" :slice="reviewSlice('before')" :kind="shownReview.before.kind" map-id="review-before" :view-id="shownReview.proposal.id"
              :positions="reviewLayoutScope ? shownReview.before.layout?.[reviewLayoutScope] : undefined" />
            <p v-else>{{ shownReview.stale ? 'Исходная ревизия устарела.' : 'Новая карта.' }}</p>
          </div>
          <div>
            <h2>Стало</h2>
            <MapsV2Canvas v-if="shownReview.proposal.operation !== 'delete'" :slice="reviewSlice('after')" :kind="shownReview.proposal.draft.kind" map-id="review-after" :view-id="shownReview.proposal.id"
              :positions="reviewLayoutScope ? shownReview.proposal.draft.layout?.[reviewLayoutScope] : undefined" />
            <p v-else>Карта будет скрыта.</p>
          </div>
          <ul v-if="!shownReview.stale && reviewChanges.length" class="space-y-1 text-sm lg:col-span-2" aria-label="Изменения графа">
            <li v-for="change in reviewChanges" :key="change.key">{{ change.label }}</li>
          </ul>
          <UButton :disabled="shownReview.stale" :loading="accepting" @click="accept">Подтвердить</UButton>
        </div>
      </template>
    </UModal>
    <nav v-if="index?.maps.length" aria-label="Карты проекта" class="flex flex-wrap gap-2">
      <UButton v-for="map in index.maps" :key="map.id" :to="{ query: { map: map.id } }"
        :variant="map.id === active?.id ? 'solid' : 'outline'">{{ map.title }}</UButton>
    </nav>
    <p v-if="listError || error" role="alert">{{ error || 'Не удалось получить список карт.' }}</p>
    <p v-else-if="listStatus === 'pending' || loading">Загрузка карты…</p>
    <p v-else-if="!active">Карты V2 ещё не созданы.</p>
    <template v-if="active && slice">
      <details v-if="connectivity.length" class="rounded-lg border border-warning p-3 text-sm">
        <summary>Диагностика карты · замечаний: {{ connectivity.length }}</summary>
        <ul class="mt-2 list-disc pl-5">
          <li v-for="(finding, index) in connectivity" :key="index">{{ finding.message }}</li>
        </ul>
      </details>
      <nav aria-label="Путь к группе" class="flex flex-wrap gap-2">
        <UButton :to="{ query: { map: active.id } }" variant="ghost">{{ active.title }}</UButton>
        <UButton v-for="item in slice.trail" :key="item.id" :to="{ query: { map: active.id, group: item.id } }" variant="ghost">{{ item.title }}</UButton>
      </nav>
      <MapsV2Canvas :slice="fullyOpen && presentation ? fullSlice(presentation.graph) : slice" :kind="active.kind" :map-id="'maps-v2:' + active.id" :view-id="fullyOpen ? 'full' : group ?? 'root'"
        :positions="fullyOpen ? undefined : activeLayout?.[layoutScope]" :notation="activeTemplate"
        @select="selected = $event" @open="navigateTo({ query: { map: active.id, group: $event } })" />
      <aside v-if="detail" class="rounded-lg border border-default p-3">
        <h2 class="font-medium">{{ detail.title }}</h2>
        <p>{{ detail.description }}</p>
        <UButton v-if="slice.nodes.some(node => node.id === detail?.id && node.expandable)"
          :to="{ query: { map: active.id, group: detail.id } }" variant="soft">Открыть группу</UButton>
      </aside>
    </template>
  </section>
</template>
