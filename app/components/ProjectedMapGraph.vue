<script setup lang="ts">
import type { MermaidEdge, MermaidOutput } from '~/utils/map-mermaid';

// При обновлении данных до загрузки холста Vue нужен собственный DOM-якорь,
// независимый от Suspense страницы Nuxt.
const GraphCanvas = defineAsyncComponent({
  loader: () => import('./StandardMapGraph.client.vue'),
  suspensible: false
});

const props = defineProps<{ graph: MermaidOutput; template: string; viewId: string; frameTitle?: string; mapId: string }>();
const emit = defineEmits<{ select: [id: string]; open: [id: string]; relation: [edge: MermaidEdge]; clear: [] }>();
const nodes = computed(() => {
  const ids = new Set(Object.keys(props.graph.nodes));
  for (const edge of props.graph.edges) {
    ids.add(edge.from);
    ids.add(edge.to);
  }
  return [...ids].map((id) => {
    const node = props.graph.nodes[id];
    return {
      id,
      title: node?.title ?? node?.id ?? props.graph.details[id] ?? id,
      ...(node?.summary ? { summary: node.summary } : {}),
      ...(props.template === 'codebase' && (node?.group || node?.expandable) ? { kind: 'group' } : {})
    };
  });
});
const edges = computed(() => props.graph.functionalLines ?? props.graph.edges.map((edge, index) => ({
  from: edge.from, to: edge.to, type: String(index),
  filterType: edge.filterType ?? edge.link?.direction ?? (props.template === 'codebase' ? 'import' : 'relation'),
  count: edge.link?.imports.length ?? 1,
  summary: edge.link ? String(edge.link.imports.length) : edge.evidence.fragment
})));
const indicators = computed(() => Object.fromEntries(Object.entries(props.graph.nodes).map(([id, node]) => [id, {
  muted: Boolean(node.ghost || node.pending),
  expandable: Boolean(node.capabilityGroup || node.group || node.flowGroup || (!node.ghost && node.expandable)),
  ...(node.group ? {
    children: node.group.moduleCount,
    incoming: node.group.usedBy.reduce((sum, edge) => sum + edge.count, 0),
    outgoing: node.group.dependsOn.reduce((sum, edge) => sum + edge.count, 0)
  } : {})
}])));
function onRelation(_from: string, _to: string, index?: string) {
  const edge = props.graph.edges[Number(index)];
  if (edge) emit('relation', edge);
}
const canvas = ref<{
  editorViewport(): { x: number; y: number; zoom: number };
  editorPositions(): Record<string, { x: number; y: number }>;
}>();
defineExpose({
  editorViewport: () => canvas.value?.editorViewport(),
  editorPositions: () => Object.fromEntries(Object.entries(canvas.value?.editorPositions() ?? {})
    .map(([id, position]) => [props.graph.nodes[id]?.id ?? id, position]))
});
</script>

<template>
  <ClientOnly>
    <GraphCanvas ref="canvas" projected :inspect-lines="!!graph.functionalLines" :template="template" :nodes="nodes" :edges="edges" :view-id="viewId" :map-id="mapId" :indicators="indicators" :frame-title="frameTitle" :frame-hierarchy="graph.frameHierarchy"
      @select="emit('select', $event)" @open="emit('open', $event)"
      @relation="onRelation" @clear="emit('clear')">
      <template #navigation><slot name="navigation" /></template>
    </GraphCanvas>
  </ClientOnly>
</template>
