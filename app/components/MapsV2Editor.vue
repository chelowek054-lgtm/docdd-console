<script setup lang="ts">
import type { MapV2Edge, MapV2Kind, MapV2Node } from '~~/server/lib/maps-v2/domain/graph';
import { MAP_V2_TEMPLATES } from '~~/server/lib/maps-v2/domain/templates';

const props = defineProps<{
  base: string;
  initial: { id: string; title: string; kind: MapV2Kind; childLimit: number; expected: number | null; nodes: MapV2Node[]; edges: MapV2Edge[] };
}>();
const emit = defineEmits<{ saved: []; cancel: [] }>();
const form = reactive({
  ...props.initial, reviewer: '',
  nodes: props.initial.nodes.map(item => ({ ...item })),
  edges: props.initial.edges.map(item => ({ ...item }))
});
const busy = ref(false);
const message = ref('');
const kinds = Object.keys(MAP_V2_TEMPLATES) as MapV2Kind[];
const rules = computed(() => MAP_V2_TEMPLATES[form.kind]);
async function save(action: 'save' | 'delete' = 'save') {
  busy.value = true;
  message.value = '';
  try {
    const result = await $fetch<{ proposal: { stage: string }; findings: { message: string }[] }>(`${props.base}/proposals`, {
      method: 'POST',
      body: { action, id: form.id, title: form.title, kind: form.kind, childLimit: form.childLimit, expected: form.expected,
        reviewer: form.reviewer.trim(), graph: {
          nodes: form.nodes.map(({ parent, ...node }) => parent ? { ...node, parent } : node),
          edges: form.edges
        } }
    });
    message.value = [result.proposal.stage === 'apply' ? 'Карта сохранена.' : 'Предложение отправлено.',
      ...result.findings.map(item => item.message)].join(' ');
    emit('saved');
  } catch (failure) {
    const data = (failure as { data?: { error?: { message?: string; detail?: string } } }).data?.error;
    message.value = [data?.message ?? 'Не удалось сохранить карту.', data?.detail].filter(Boolean).join(' ');
  } finally {
    busy.value = false;
  }
}
function remove() {
  if (window.confirm('Скрыть карту? Администратор сможет восстановить её.')) void save('delete');
}
</script>

<template>
  <form class="space-y-4 rounded-lg border border-default p-4" @submit.prevent="save()">
    <div class="flex flex-wrap gap-2">
      <UFormField label="ID"><UInput v-model="form.id" :disabled="form.expected !== null" required /></UFormField>
      <UFormField label="Название"><UInput v-model="form.title" required /></UFormField>
      <UFormField label="Тип"><USelect v-model="form.kind" :items="kinds" :disabled="form.expected !== null" /></UFormField>
      <UFormField label="Лимит группы"><UInput v-model.number="form.childLimit" type="number" min="1" required /></UFormField>
      <UFormField label="Логин проверяющего"><UInput v-model="form.reviewer" /></UFormField>
      <UButton type="submit" :loading="busy">Сохранить</UButton>
    </div>
    <h2 class="font-medium">Узлы</h2>
    <div v-for="(node, i) in form.nodes" :key="i" class="flex flex-wrap gap-2">
      <UInput v-model="node.id" aria-label="ID узла" placeholder="ID" required />
      <UInput v-model="node.title" aria-label="Название узла" placeholder="Название" required />
      <USelect v-model="node.type" :items="[...rules.nodeTypes]" aria-label="Тип узла" />
      <UInput v-model="node.parent" aria-label="Родитель" placeholder="ID группы" />
      <UInput v-model="node.description" aria-label="Описание узла" placeholder="Описание" />
      <UButton type="button" variant="ghost" @click="form.nodes.splice(i, 1)">Убрать узел</UButton>
    </div>
    <UButton type="button" variant="soft" @click="form.nodes.push({ id: '', title: '', type: 'group' })">Добавить узел</UButton>
    <h2 class="font-medium">Связи</h2>
    <div v-for="(edge, i) in form.edges" :key="i" class="flex flex-wrap gap-2">
      <UInput v-model="edge.id" aria-label="ID связи" placeholder="ID" required />
      <UInput v-model="edge.from" aria-label="Откуда" placeholder="Откуда" required />
      <UInput v-model="edge.to" aria-label="Куда" placeholder="Куда" required />
      <USelect v-model="edge.type" :items="[...rules.edgeTypes]" aria-label="Тип связи" />
      <UInput v-model="edge.description" aria-label="Описание связи" placeholder="Описание" />
      <UButton type="button" variant="ghost" @click="form.edges.splice(i, 1)">Убрать связь</UButton>
    </div>
    <UButton type="button" variant="soft" @click="form.edges.push({ id: '', from: '', to: '', type: rules.edgeTypes[0] ?? '' })">Добавить связь</UButton>
    <p v-if="message" role="status">{{ message }}</p>
    <div class="flex gap-2">
      <UButton type="submit" :loading="busy">Сохранить</UButton>
      <UButton type="button" variant="ghost" @click="emit('cancel')">Закрыть</UButton>
      <UButton v-if="form.expected !== null" type="button" color="error" variant="soft" :disabled="busy" @click="remove">Удалить карту</UButton>
    </div>
  </form>
</template>
