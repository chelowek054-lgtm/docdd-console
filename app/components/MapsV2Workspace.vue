<script setup lang="ts">
import type { readMapV2Slice } from '~~/server/lib/maps-v2/application/read-slice';
import type { MapV2Revision } from '~~/server/lib/maps-v2/infrastructure/files';
import type { MapV2Proposal } from '~~/server/lib/maps-v2/application/proposals';
import { MAP_V2_CHANGE_LABEL, mapsV2Diff } from '~/utils/maps-v2-diff';

import { linkEditorKey } from '~/utils/map-link-editor';
import type { Destination } from '~~/server/lib/maps-v2/application/destinations';

type Slice = NonNullable<ReturnType<typeof readMapV2Slice>>;
interface Entry { id: string; title: string; kind: MapV2Revision['kind'] }
const route = useRoute();
const base = computed(() => `/api/projects/${encodeURIComponent(String(route.params.id))}/maps-v2`);
const props = defineProps<{ modern: boolean; catalog: { maps: Entry[]; canCreate: boolean; canEditTemplate: boolean }; refresh: () => Promise<void> }>();
const index = computed(() => props.catalog);
const refresh = props.refresh;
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
  if (!props.modern) return undefined;
  const maps = index.value?.maps ?? [];
  if (route.query.map) return maps.find(map => map.id === route.query.map);
  return maps.find(map => map.kind === 'strategic') ?? maps[0];
});
const group = computed(() => typeof route.query.group === 'string' ? route.query.group : undefined);
const slice = shallowRef<Slice>();
const links = shallowRef<Destination[]>([]);
const linkRevision = ref<number>();
const bibliography = ref<{ doi: string; count: number }[]>([]);
const recordStates = ref<Record<string, string>>({});
provide('mapRecordStates', recordStates);
provide(linkEditorKey, {
  options: () => linkRevision.value ? index.value?.maps ?? [] : [],
  reviewerRequired: () => !index.value?.canEditTemplate,
  async publish(data) {
    const id = active.value?.id;
    const url = base.value;
    const response = await $fetch<{ proposal: MapV2Proposal }>(url + '/proposals', {
      method: 'POST', body: { ...data, action: 'publish-link', id, expected: linkRevision.value }
    });
    if (response.proposal.stage !== 'apply') {
      await refreshQueue();
      return false;
    }
    const result = await $fetch<{ links: Destination[] }>(url + '/' + id);
    if (url === base.value && id === active.value?.id) links.value = result.links;
    return true;
  }
});
const revision = computed(() => typeof route.query.revision === 'string' ? route.query.revision : undefined);
const activeLayout = shallowRef<MapV2Revision['layout']>();
const activeTemplate = shallowRef<MapV2Revision['template']>();
const templateEditor = shallowRef<MapV2Revision>();
const layoutScope = computed(() => group.value ? `group:${group.value}` : 'root');
const connectivity = shallowRef<{ code: string; id?: string; message: string }[]>([]);
const loading = ref(false);
const mounted = ref(false);
onMounted(() => { mounted.value = true });
const error = ref('');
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
    trail: [], outside: [], nodes: graph.nodes.map(node => ({ ...node, expandable: false, childCount: 0 })),
    edges: graph.edges.map(edge => ({ from: edge.from, to: edge.to, type: edge.type, members: [edge] })),
    endpointTitles: Object.fromEntries(graph.nodes.map(node => [node.id, node.title]))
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

watch([mounted, base, active, group, revision], async ([ready, url, map, scope, version], _, onCleanup) => {
  if (!ready) return;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  slice.value = undefined;
  linkRevision.value = undefined;
  activeLayout.value = undefined;
  activeTemplate.value = undefined;
  templateEditor.value = undefined;
  connectivity.value = [];
  fullyOpen.value = false;
  editor.value = undefined;
  error.value = '';
  loading.value = Boolean(map);
  if (!map) return;
  try {
    const response = await $fetch<{ map: Pick<MapV2Revision, 'layout' | 'template' | 'revision'>; canLink: boolean; bibliography: typeof bibliography.value; records: Record<string, string>; slice: Slice; links: Destination[]; findings?: typeof connectivity.value }>(`${url}/${encodeURIComponent(map.id)}`, { query: { group: scope, revision: version }, signal: controller.signal });
    if (!controller.signal.aborted) {
      slice.value = response.slice;
      links.value = response.links;
      bibliography.value = response.bibliography;
      recordStates.value = response.records;
      linkRevision.value = response.canLink ? response.map.revision : undefined;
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
  <section class="map-workspace space-y-2">
    <div class="flex flex-wrap items-center gap-1.5">
      <UDropdownMenu v-if="queue?.proposals.length" :items="queue.proposals.map(item => ({
        icon: 'i-lucide-file-diff', label: item.proposal.draft.title, onSelect: () => { shownReview = item; }
      }))">
        <UButton v-bind="mapButtonProps" :disabled="!mounted" icon="i-lucide-inbox" variant="soft" class="rounded-lg" trailing-icon="i-lucide-chevron-down">
          На подтверждение
          <UBadge color="primary" size="xs" class="h-4 min-w-4 justify-center rounded-full px-1 py-0 tabular-nums">{{ queue.proposals.length }}</UBadge>
        </UButton>
      </UDropdownMenu>
      <UButton v-bind="mapButtonProps" v-if="index?.canCreate" icon="i-lucide-plus" variant="outline" color="neutral" class="rounded-lg" @click="editor = { id: '', title: '', kind: 'custom', childLimit: 13, expected: null, nodes: [], edges: [] }">Новая карта</UButton>
      <UButton v-bind="mapButtonProps" v-if="active && !revision" :disabled="!slice" color="neutral" variant="ghost" icon="i-lucide-pencil" @click="edit">Редактировать</UButton>
      <UButton v-bind="mapButtonProps" v-if="active && !revision && index?.canEditTemplate" :disabled="!slice" color="neutral" variant="ghost" icon="i-lucide-layout-template" @click="async () => { templateEditor = await loadFull() }">Редактировать шаблон</UButton>
      <UButton v-bind="mapButtonProps" v-if="active && !revision && !fullyOpen" :disabled="!slice" color="neutral" variant="ghost" icon="i-lucide-maximize-2" @click="full">Показать всю карту</UButton>
      <UButton v-bind="mapButtonProps" v-if="fullyOpen" color="neutral" variant="ghost" icon="i-lucide-undo-2" @click="fullyOpen = false">Вернуться к уровню</UButton>
    </div>
    <p v-if="actionMessage" role="status">{{ actionMessage }}</p>
    <MapsV2TemplateEditor v-if="templateEditor" :key="templateEditor.id" :base="base" :map="templateEditor"
      @close="templateEditor = undefined" @saved="templateEditor = undefined; refresh()" />
    <MapsV2Editor v-if="editor" :key="editor.id" :base="base" :initial="editor" :group="editor.expected === null ? undefined : group" :positions="activeLayout?.[layoutScope]"
      :notation="editor.expected === null ? undefined : activeTemplate"
      @cancel="editor = undefined" @saved="refresh(); refreshQueue()" />
    <UModal :open="!!shownReview" title="Было / Стало" :ui="{ content: 'sm:max-w-7xl' }" @update:open="shownReview = undefined">
      <template #body>
        <div v-if="shownReview?.proposal.link" class="rounded-lg border border-default p-4">
          <h3 class="font-semibold">{{ shownReview.proposal.link.shared ? 'Общее определение' : 'Новый переход' }} · {{ shownReview.proposal.link.label }}</h3>
          <p>Из {{ shownReview.proposal.link.from.map }} · {{ shownReview.proposal.link.from.node || shownReview.proposal.link.from.edge }}</p>
          <p v-if="'record' in shownReview.proposal.link.to">К документу {{ shownReview.proposal.link.to.record }}</p>
          <p v-else>В {{ shownReview.proposal.link.to.map }} · {{ shownReview.proposal.link.to.node || shownReview.proposal.link.to.edge }} · {{ shownReview.proposal.link.to.revision || 'актуальная версия' }}</p>
        </div>
        <div v-if="shownReview" class="grid gap-4 lg:grid-cols-2">
          <div>
            <h2>Было</h2>
            <MapsV2Canvas v-if="shownReview.before" :slice="reviewSlice('before')" :kind="shownReview.before.kind" map-id="review-before" :view-id="shownReview.proposal.id"
              :notation="shownReview.before.template"
              :positions="reviewLayoutScope ? shownReview.before.layout?.[reviewLayoutScope] : undefined" />
            <p v-else>{{ shownReview.stale ? 'Исходная ревизия устарела.' : 'Новая карта.' }}</p>
          </div>
          <div>
            <h2>Стало</h2>
            <MapsV2Canvas v-if="shownReview.proposal.operation !== 'delete'" :slice="reviewSlice('after')" :kind="shownReview.proposal.draft.kind" map-id="review-after" :view-id="shownReview.proposal.id"
              :notation="shownReview.proposal.draft.template"
              :positions="reviewLayoutScope ? shownReview.proposal.draft.layout?.[reviewLayoutScope] : undefined" />
            <p v-else>Карта будет скрыта.</p>
          </div>
          <ul v-if="!shownReview.stale && reviewChanges.length" class="space-y-1 text-sm lg:col-span-2" aria-label="Изменения графа">
            <li v-for="change in reviewChanges" :key="change.key">{{ change.label }}</li>
          </ul>
          <div class="flex justify-end border-t border-default pt-4 lg:col-span-2">
            <UButton v-bind="mapButtonProps" icon="i-lucide-check" class="rounded-lg px-5 shadow-sm" :disabled="shownReview.stale" :loading="accepting" @click="accept">Подтвердить</UButton>
          </div>
        </div>
      </template>
    </UModal>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="loading">Загрузка карты…</p>
    <p v-else-if="modern && !active && route.query.map" role="alert">Карта не найдена или недоступна.</p>
    <p v-else-if="modern && !active">Нет опубликованных карт.</p>
    <template v-if="active && slice">
      <details v-if="connectivity.length" class="rounded-lg border border-warning p-3 text-sm">
        <summary class="map-summary">Диагностика карты · замечаний: {{ connectivity.length }}</summary>
        <ul class="mt-2 list-disc pl-5">
          <li v-for="(finding, index) in connectivity" :key="index">{{ finding.message }}</li>
        </ul>
      </details>
      <nav aria-label="Путь к группе" class="flex flex-wrap items-center gap-1">
        <UButton v-bind="mapButtonProps" :to="{ query: { map: active.id, revision } }" variant="ghost">{{ active.title }}</UButton>
        <UButton v-bind="mapButtonProps" v-for="item in slice.trail" :key="item.id" :to="{ query: { map: active.id, revision, group: item.id } }" variant="ghost">{{ item.title }}</UButton>
      </nav>
      <p v-if="revision" class="text-xs text-muted">Архивная версия {{ revision }} · только чтение</p>
      <details v-if="bibliography.length" class="rounded-lg border border-default p-3 text-sm">
        <summary class="map-summary">Источники уровня · {{ bibliography.length }}</summary>
        <p v-for="paper in bibliography" :key="paper.doi" class="mt-2 wrap-anywhere">
          <a :href="'https://doi.org/' + paper.doi" target="_blank" rel="noopener noreferrer" class="underline">{{ paper.doi }}</a> · выписок {{ paper.count }}
        </p>
      </details>
      <MapsV2Destinations :links="links" at="map" />
      <details class="text-sm">
        <summary class="map-summary">Узлы и связи списком</summary>
        <div class="mt-2 grid gap-2 sm:grid-cols-2">
          <UButton v-bind="mapButtonProps" v-for="n in [...slice.nodes, ...slice.outside]" :key="'n'+n.id" variant="soft" :to="{ query: { ...route.query, node: n.id, edge: undefined } }">{{ n.title }}</UButton>
          <UButton v-bind="mapButtonProps" v-for="e in slice.edges.flatMap(line => line.members)" :key="'e'+e.id" variant="outline" :to="{ query: { ...route.query, edge: e.id, node: undefined } }">{{ e.description || e.type }}</UButton>
        </div>
      </details>
      <MapsV2Canvas :links="links" :slice="fullyOpen && presentation ? fullSlice(presentation.graph) : slice" :kind="active.kind" :map-id="'maps-v2:' + active.id" :view-id="fullyOpen ? 'full' : group ?? 'root'"
        :positions="fullyOpen ? undefined : activeLayout?.[layoutScope]" :notation="activeTemplate"
        @open="navigateTo({ query: { map: active.id, revision, group: $event } })" />
    </template>
  </section>
</template>
