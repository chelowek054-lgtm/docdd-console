<script setup lang="ts">
import type { ContextTree, ContextRelation, DomainState } from '~~/server/lib/domain-map';
import { standardFor } from '~~/server/lib/map-core';
import { domainEditorGraph, domainGraph } from '~/utils/domain-graph';

/**
 * Доменная карта на экране «Стратегия» (R-0119, A-0004): вторая после стратегической.
 * Контекст со словарём и агрегатами раскрывается до слоёв, модулей и файлов —
 * их сервер берёт из кодовой карты по корню контекста. Компонент только показывает:
 * карту заводит запись `map` с блоком `docdd-domain`.
 */
function copyPath(path: string) { void navigator.clipboard.writeText(path); }
const props = defineProps<{ projectId: string }>();
const { t } = useT();
const route = useRoute();
const { allowed } = useMe(() => props.projectId);
const editing = ref(false);
type Position = { x: number; y: number };
const reader = ref<{ editorViewport: () => Position & { zoom: number }; editorPositions: () => Record<string, Position> }>();
const initialViewport = ref<(Position & { zoom: number })>();
const initialPositions = ref<Record<string, Position>>();
function toggleEditor() {
  if (!editing.value && reader.value) {
    initialPositions.value = Object.fromEntries(Object.entries(reader.value.editorPositions())
      .map(([id, position]) => [domainEditorId(id), position]));
    initialViewport.value = Object.keys(initialPositions.value).length ? reader.value.editorViewport() : undefined;
  }
  editing.value = !editing.value;
}
const canEdit = computed(() => allowed('edit_draft').allowed);
const domainEditorId = (id: string) => id.startsWith('node:') ? id.slice(5) : id;
const editorScope = computed(() => {
  const id = route.query['group-domain'];
  return typeof id === 'string' ? domainEditorId(id) : '';
});

interface DomainView { capabilityTitles?: Record<string, string>; domain?: DomainState; domainTree?: ContextTree[] }
const { data, pending, refresh } = useFetch<DomainView>(() => `/api/projects/${props.projectId}/map?kind=domain`, {
  key: () => `domain-map:${props.projectId}`, server: false, lazy: true
});

const trees = computed(() => data.value?.domainTree ?? []);
const relations = computed<ContextRelation[]>(() => data.value?.domain?.relations ?? []);
const graph = computed(() => data.value?.domain ? domainGraph(data.value.domain) : { nodes: [], edges: [] });
const subjectNodes = computed(() => data.value?.domain?.nodes ?? []);
const editorGraph = computed(() => data.value?.domain ? domainEditorGraph(data.value.domain) : { nodes: [], edges: [] });
const subjectTitles = computed(() => new Map(subjectNodes.value.map((node) => [node.id, node.title ?? node.id])));
const notation = standardFor('domain')!.standard;
const kinds = new Map(notation.nodeKinds.map((kind) => [kind.id, kind.title]));
const edgeTitles = new Map(notation.edgeKinds.map((edge) => [edge.id, edge.title]));
const titleOf = computed(() => new Map(trees.value.map((item) => [item.context.id, item.context.title ?? item.context.id])));
const KIND_COLOR: Record<string, 'primary' | 'neutral' | 'info'> = { core: 'primary', supporting: 'info', generic: 'neutral' };
</script>

<template>
  <section class="space-y-3" :aria-label="t('dm.title')">
    <div class="flex flex-wrap items-baseline gap-2">
      <h2 class="text-lg font-semibold">{{ t('dm.title') }}</h2>
      <p class="text-sm text-muted">{{ t('dm.hint') }}</p>
    </div>

    <p v-if="pending && !data" class="text-sm text-muted">{{ t('st2.loading') }}</p>
    <div v-else-if="!graph.nodes.length" class="rounded-lg border border-dashed border-warning/50 p-6 text-sm">
      <p class="font-medium">{{ t('dm.empty') }}</p>
      <p class="mt-1 text-muted">{{ t('dm.emptyHint') }}</p>
    </div>

    <UButton v-if="canEdit" size="sm" variant="soft" :icon="editing ? 'i-lucide-eye' : 'i-lucide-pencil'"
      :aria-pressed="editing" @click="toggleEditor">{{ t(editing ? 'maps.editor.view' : 'maps.editor.open') }}</UButton>
    <ClientOnly v-if="editing && canEdit">
      <MapFlowEditor template="domain" :project-id="projectId" :scope="editorScope" :capabilities="editorGraph.nodes"
        :relations="editorGraph.edges" :domain="data?.domain" v-bind="{ initialViewport, initialPositions }" @saved="refresh()" />
    </ClientOnly>
    <LazyStandardMapGraph v-if="graph.nodes.length" v-show="!editing || !canEdit" ref="reader" template="domain" :nodes="graph.nodes" :edges="graph.edges">
      <template #node-details="{ node: selected, select }">
        <div class="mt-2 space-y-2">
      <UCard v-for="node in subjectNodes.filter((item) => selected.id === 'node:' + item.id)" :key="`subject:${node.id}`">
        <p class="text-xs text-muted">{{ kinds.get(node.kind ?? 'concept') ?? node.kind }}</p>
        <p class="font-medium">{{ node.title ?? node.id }}</p>
        <p v-if="node.summary" class="text-sm text-muted">{{ node.summary }}</p>
      </UCard>
      <UCard v-for="tree in trees.filter((item) => selected.id === 'context:' + item.context.id || item.aggregates.some((aggregate) => selected.id === 'aggregate:' + aggregate.id))" :key="tree.context.id" :ui="{ body: 'space-y-3' }">
        <div class="flex flex-wrap items-start gap-2">
          <UIcon name="i-lucide-boxes" class="mt-0.5 size-5 shrink-0 text-primary" />
          <div class="min-w-0 flex-1">
            <p v-if="selected.id !== 'context:' + tree.context.id" class="font-medium">{{ tree.context.title ?? tree.context.id }}</p>
            <p v-if="tree.context.summary && selected.id !== 'context:' + tree.context.id" class="text-xs text-muted">{{ tree.context.summary }}</p>
          </div>
          <UBadge v-if="tree.context.kind" :color="KIND_COLOR[tree.context.kind] ?? 'neutral'" variant="soft" size="sm">{{ t(`dm.kind.${tree.context.kind}`) }}</UBadge>
        </div>

        <div v-if="tree.context.capabilities?.length" class="flex flex-wrap gap-1">
          <UBadge v-for="cap in tree.context.capabilities" :key="cap" color="neutral" variant="outline" size="sm">{{ data?.capabilityTitles?.[cap] ?? cap }}</UBadge>
        </div>

        <div v-if="tree.context.language?.length">
          <p class="mb-2 text-base font-semibold">{{ t('dm.language') }}</p>
          <ul class="space-y-2 text-sm">
            <li v-for="term in tree.context.language" :key="term.term" class="flex flex-wrap items-baseline justify-between gap-1">
              <span class="font-medium">{{ term.term }}</span><span v-if="term.meaning" class="text-muted"> — {{ term.meaning }}</span>
              <code v-if="term.code" class="ml-2 rounded bg-accented px-1 text-xs">{{ term.code }}</code>
            </li>
          </ul>
        </div>

        <div v-for="aggregate in tree.aggregates.filter((item) => selected.id === 'context:' + tree.context.id || selected.id === 'aggregate:' + item.id)" :key="aggregate.id" class="rounded-md border border-default p-2 text-sm">
          <p class="font-medium">{{ t('dm.aggregate') }}: {{ aggregate.title ?? aggregate.id }}<span v-if="aggregate.root" class="text-muted"> · {{ t('dm.root') }} <code>{{ aggregate.root }}</code></span></p>
          <ul v-if="aggregate.invariants?.length" class="mt-1 list-disc pl-5 text-xs">
            <li v-for="rule in aggregate.invariants" :key="rule">{{ rule }}</li>
          </ul>
          <p v-else class="mt-1 text-xs text-warning">{{ t('dm.noInvariants') }}</p>
          <p v-for="part in (['entities', 'valueObjects', 'policies', 'events'] as const)" v-show="aggregate[part]?.length" :key="part" class="mt-1 text-xs">
            <span class="text-muted">{{ t(`dm.${part}`) }}:</span> {{ (aggregate[part] ?? []).join(', ') }}
          </p>
        </div>

        <details v-if="tree.layers.length || tree.context.root" class="text-sm">
          <summary class="cursor-pointer font-semibold">{{ t('dm.code', { n: tree.files }) }}</summary>
          <button v-if="tree.context.root" type="button" class="mt-2 break-all text-left font-mono text-xs underline" title="Скопировать путь" @click="copyPath(tree.context.root)">{{ tree.context.root }} ⧉</button>
          <ul class="mt-2 space-y-1">
            <li v-for="layer in tree.layers" :key="layer.layer">
              <details>
                <summary class="cursor-pointer">
                  <code :class="layer.clean ? '' : 'text-warning'">{{ layer.layer }}</code>
                  <span v-if="!layer.clean" class="text-xs text-warning"> · {{ t('dm.notLayer') }}</span>
                </summary>
                <ul class="ml-4 space-y-1">
                  <li v-for="module in layer.modules" :key="module.path">
                    <details>
                      <summary class="cursor-pointer text-xs">{{ module.id ?? t('dm.noModule') }} <code class="text-muted">{{ module.path }}</code></summary>
                      <ul class="ml-4 text-xs text-muted">
                        <li v-for="file in module.files" :key="file"><NuxtLink :to="`/projects/${projectId}/file?path=${encodeURIComponent(file)}`" class="hover:underline">{{ file }}</NuxtLink><button type="button" class="ml-1" title="Скопировать путь" @click="copyPath(file)">⧉</button></li>
                      </ul>
                    </details>
                  </li>
                </ul>
              </details>
            </li>
          </ul>
        </details>

      </UCard>
    </div>

    <ul v-if="data?.domain?.edges?.length" class="text-sm">
      <li v-for="edge in data.domain.edges.filter((item) => [item.from, item.to].some((id) => selected.id === 'node:' + id))" :key="`${edge.from}>${edge.to}:${edge.type}`">
        {{ subjectTitles.get(edge.from) ?? edge.from }} → {{ subjectTitles.get(edge.to) ?? edge.to }}
        <UBadge color="neutral" variant="outline" size="sm">{{ edgeTitles.get(edge.type) ?? edge.type }}</UBadge>
        <span v-if="edge.summary" class="text-muted"> {{ edge.summary }}</span>
      </li>
    </ul>
    <div v-if="relations.length" class="text-sm">
      <p class="text-xs font-medium text-muted">{{ t('dm.relations') }}</p>
      <ul>
        <li v-for="relation in relations.filter((item) => [item.from, item.to].some((id) => selected.id === 'context:' + id))" :key="`${relation.from}>${relation.to}:${relation.kind}`">
          <button type="button" class="my-1 block w-full rounded-lg bg-elevated p-2 text-left font-semibold" @click="select('context:' + (selected.id === 'context:' + relation.from ? relation.to : relation.from))">
            {{ titleOf.get(relation.from) ?? relation.from }} → {{ titleOf.get(relation.to) ?? relation.to }}
          </button>
          <UBadge color="neutral" variant="outline" size="sm">{{ relation.kind }}</UBadge>
          <span v-if="relation.summary" class="text-muted"> {{ relation.summary }}</span>
        </li>
      </ul>
    </div>
      </template>
    </LazyStandardMapGraph>
  </section>
</template>
