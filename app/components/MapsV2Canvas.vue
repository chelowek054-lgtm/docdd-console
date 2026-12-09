<script setup lang="ts">
import type { readMapV2Slice } from '~~/server/lib/maps-v2/application/read-slice';

type Slice = NonNullable<ReturnType<typeof readMapV2Slice>>;
const props = defineProps<{ slice: Slice; kind: string; mapId: string; viewId: string }>();
const emit = defineEmits<{ select: [id: string]; open: [id: string] }>();
const nodes = computed(() => [...props.slice.nodes, ...props.slice.outside].map(node => ({
  ...node, kind: node.type, summary: node.description
})));
const indicators = computed(() => Object.fromEntries([
  ...props.slice.nodes.map(node => [node.id, { expandable: node.expandable }]),
  ...props.slice.outside.map(node => [node.id, { muted: true }])
]));
const edges = computed(() => props.slice.edges.flatMap(line => line.members.map(edge => ({
  from: line.from, to: line.to, type: line.type, summary: edge.description
}))));
</script>

<template>
  <LazyStandardMapGraph projected inspect-lines inspect-on-click :nodes="nodes" :edges="edges"
    :template="kind" :map-id="mapId" :view-id="viewId" :indicators="indicators"
    @select="emit('select', $event)" @open="emit('open', $event)" />
</template>
