<script setup lang="ts">
import { MAP_V2_PADDING_MAX, MAP_V2_PADDING_MIN, MAP_V2_SHAPES, type MapV2TemplateDefinition } from '~~/server/lib/maps-v2/domain/template-definition';
import { MAP_V2_NOTATION } from '~~/server/lib/maps-v2/domain/templates';
import type { MapV2Revision } from '~~/server/lib/maps-v2/infrastructure/files';
import { MAP_SHAPES } from '~/utils/map-shapes';

const props = defineProps<{ base: string; map: MapV2Revision }>();
const emit = defineEmits<{ saved: []; close: [] }>();
const initial: MapV2TemplateDefinition = props.map.template ?? MAP_V2_NOTATION[props.map.kind];
const form = reactive({ ...initial, fields: (initial.fields ?? []).map(f => ({ ...f })), nodes: initial.nodes.map(node => ({ ...node })), edges: initial.edges.map(edge => ({ ...edge })) });
const busy = ref(false);
const error = ref('');
async function save() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await $fetch(`${props.base}/${encodeURIComponent(props.map.id)}/template`, {
      method: 'PUT', body: { expected: props.map.revision, template: form }
    });
    emit('saved');
  } catch (failure) {
    const data = (failure as { data?: { error?: { message?: string; blockers?: { message: string }[] } } }).data?.error;
    error.value = [data?.message ?? 'Не удалось сохранить шаблон.', ...(data?.blockers?.map(item => item.message) ?? [])].join('\n');
  } finally { busy.value = false; }
}
</script>

<template>
  <form class="space-y-3 rounded-lg border border-default p-4" @submit.prevent="save">
    <h2 class="font-medium">Шаблон · {{ map.title }}</h2>
    <UFormField :size="mapControlSize" label="Название шаблона"><UInput :size="mapControlSize" v-model="form.title" required /></UFormField>
    <UCheckbox v-model="form.requireNodeDescriptions" label="Требовать описания узлов" />
    <UCheckbox v-model="form.requireEdgeDescriptions" label="Требовать описания связей" />
    <h3>Типы узлов</h3>
    <div v-for="(node, index) in form.nodes" :key="index" class="flex flex-wrap items-center gap-2">
      <UInput :size="mapControlSize" v-model="node.id" aria-label="ID типа узла" required />
      <UInput :size="mapControlSize" v-model="node.title" aria-label="Название типа узла" required />
      <USelect :size="mapControlSize" v-model="node.shape" :items="[...MAP_V2_SHAPES]" aria-label="Форма" />
      <UInput :size="mapControlSize" type="number" :model-value="node.padding ?? 0" :min="MAP_V2_PADDING_MIN" :max="MAP_V2_PADDING_MAX"
        aria-label="Дополнительный отступ текста, px" @update:model-value="node.padding = Number($event)" />
      <input v-model="node.color" type="color" aria-label="Цвет">
      <svg viewBox="0 0 100 60" width="56" height="34" aria-label="Предпросмотр формы">
        <path :d="MAP_SHAPES[node.shape]" fill="var(--ui-bg)" :stroke="node.color" stroke-width="2" />
      </svg>
      <UButton v-bind="mapButtonProps" type="button" variant="ghost" @click="form.nodes.splice(index, 1)">Убрать</UButton>
    </div>
    <UButton v-bind="mapButtonProps" type="button" variant="soft" @click="form.nodes.push({ id: '', title: '', color: '#4267a5', shape: 'rounded' })">Добавить тип узла</UButton>
    <h3>Типы связей</h3>
    <div v-for="(edge, index) in form.edges" :key="index" class="flex flex-wrap items-center gap-2">
      <UInput :size="mapControlSize" v-model="edge.id" aria-label="ID типа связи" required />
      <UInput :size="mapControlSize" v-model="edge.title" aria-label="Название типа связи" required />
      <USelect :size="mapControlSize" v-model="edge.line" :items="['solid', 'dashed', 'dotted']" aria-label="Линия" />
      <UButton v-bind="mapButtonProps" type="button" variant="ghost" @click="form.edges.splice(index, 1)">Убрать</UButton>
    </div>
    <UButton v-bind="mapButtonProps" type="button" variant="soft" @click="form.edges.push({ id: '', title: '', line: 'solid' })">Добавить тип связи</UButton>
    <MapsV2Schema v-model="form.fields" :graph="map.graph" :original="initial.fields ?? []" />
    <p v-if="error" class="whitespace-pre-line" role="alert">{{ error }}</p>
    <div class="flex gap-2">
      <UButton v-bind="mapButtonProps" type="submit" :loading="busy">Сохранить версию шаблона</UButton>
      <UButton v-bind="mapButtonProps" type="button" variant="ghost" @click="emit('close')">Закрыть</UButton>
    </div>
  </form>
</template>
