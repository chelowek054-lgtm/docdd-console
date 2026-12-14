<script setup lang="ts">
import type { readMapV2Slice } from '~~/server/lib/maps-v2/application/read-slice';
import type { MapPositions } from '~/utils/map-layout-restore';
import type { MapV2TemplateDefinition } from '~~/server/lib/maps-v2/domain/template-definition';
import { MAP_V2_NOTATION } from '~~/server/lib/maps-v2/domain/templates';
import type { MapV2Kind } from '~~/server/lib/maps-v2/domain/graph';

type Slice = NonNullable<ReturnType<typeof readMapV2Slice>>;
const props = defineProps<{ links?: import('~~/server/lib/maps-v2/application/destinations').Destination[]; slice: Slice; kind: MapV2Kind; mapId: string; viewId: string; editing?: boolean; positions?: MapPositions | undefined; notation?: MapV2TemplateDefinition | undefined }>();
const emit = defineEmits<{ select: [id: string]; open: [id: string]; selectArea: [ids: string[]]; proposeLayout: [positions: MapPositions] }>();
const nodes = computed(() => [...props.slice.nodes, ...props.slice.outside].map(node => ({
  ...node, kind: node.type, summary: node.description
})));
const indicators = computed(() => Object.fromEntries([
  ...props.slice.nodes.map(node => [node.id, { expandable: node.expandable, children: node.childCount }]),
  ...props.slice.outside.map(node => [node.id, { muted: true, expandable: node.expandable, children: node.childCount }])
]));
const edges = computed(() => props.slice.edges.flatMap(line => line.members.map(edge => ({
  from: line.from, to: line.to, type: line.type, summary: edge.description,
  originalId: edge.id, originalFrom: edge.from, originalTo: edge.to
}))));
const facts = computed(() => new Map(props.slice.edges.flatMap(line => line.members.map(edge => [edge.id, edge] as const))));
</script>

<template>
  <LazyStandardMapGraph projected :linked-view="!!links" inspect-lines inspect-on-click review-layout :initial-positions="positions" :notation="notation ?? MAP_V2_NOTATION[kind]" :nodes="nodes" :edges="edges"
    :frame-title="slice.trail.at(-1)?.title" :endpoint-titles="slice.endpointTitles"
    :template="kind === 'custom' ? 'strategic' : kind" :map-id="mapId" :view-id="viewId" :indicators="indicators" :select-area="editing ?? false"
    @select="emit('select', $event)" @open="emit('open', $event)" @select-area="emit('selectArea', $event)" @propose-layout="emit('proposeLayout', $event)">
    <template #node-details="{ node }">
      <MapsV2Facts :item="nodes.find(n => n.id === node.id) ?? {}" :fields="notation?.fields ?? []" scope="узел" />
      <MapsV2Destinations v-if="links" :links="links" :at="'node:' + node.id" />
    </template>
    <template #edge-details="{ member }">
      <MapsV2Facts :item="facts.get(member.originalId ?? '') ?? {}" :fields="notation?.fields ?? []" scope="связь" />
      <MapsV2Destinations v-if="links" :links="links" :at="'edge:' + member.originalId" />
    </template>
  </LazyStandardMapGraph>
</template>
