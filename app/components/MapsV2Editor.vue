<script setup lang="ts">
import type { MapV2Edge, MapV2Kind, MapV2Node } from '~~/server/lib/maps-v2/domain/graph';
import { MAP_V2_TEMPLATES } from '~~/server/lib/maps-v2/domain/templates';

const props = defineProps<{
  base: string;
  group?: string | undefined;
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
const showConnectivity = ref(false);
const acceptDisconnected = ref(false);
watch(form, () => { showConnectivity.value = false; acceptDisconnected.value = false; }, { deep: true });
const selectedNodes = ref<MapV2Node[]>([]);
const groupId = ref('');
const groupTitle = ref('');
const groupDescription = ref('');
const kinds = Object.keys(MAP_V2_TEMPLATES) as MapV2Kind[];
const rules = computed(() => MAP_V2_TEMPLATES[form.kind]);
const visibleNodes = computed(() => form.nodes.filter(node => (node.parent || undefined) === props.group));
const visibleEdges = computed(() => {
  const ids = new Set(visibleNodes.value.map(node => node.id));
  if (props.group) ids.add(props.group);
  return form.edges.filter(edge => !edge.from || !edge.to || ids.has(edge.from) || ids.has(edge.to));
});
function addNode() {
  form.nodes.push({ id: '', title: '', type: 'group', ...(props.group ? { parent: props.group } : {}) });
}
function toggleNode(node: MapV2Node, checked: boolean | 'indeterminate') {
  selectedNodes.value = checked === true
    ? [...selectedNodes.value, node] : selectedNodes.value.filter(item => item !== node);
}
function groupSelection() {
  const id = groupId.value.trim();
  const title = groupTitle.value.trim();
  const items = selectedNodes.value;
  const parent = items[0]?.parent || undefined;
  if (!id || !title || items.length < 2 || form.nodes.some(node => node.id === id)
      || items.some(node => (node.parent || undefined) !== parent)) {
    message.value = 'Выберите соседние узлы и введите уникальный ID и название группы.';
    return;
  }
  form.nodes.push({ id, title, type: 'group', description: groupDescription.value.trim(), ...(parent ? { parent } : {}) });
  for (const node of items) node.parent = id;
  selectedNodes.value = [];
  groupId.value = '';
  groupTitle.value = '';
  groupDescription.value = '';
  message.value = '';
}
function removeNode(index: number) {
  const node = form.nodes[index];
  if (!node) return;
  toggleNode(node, false);
  form.nodes.splice(index, 1);
}
async function save(action: 'save' | 'delete' = 'save') {
  busy.value = true;
  message.value = '';
  try {
    const result = await $fetch<{ proposal: { stage: string }; findings: { message: string }[] }>(`${props.base}/proposals`, {
      method: 'POST',
      body: { action, id: form.id, title: form.title, kind: form.kind, childLimit: form.childLimit, expected: form.expected, acceptDisconnected: acceptDisconnected.value,
        reviewer: form.reviewer.trim(), graph: {
          nodes: form.nodes.map(({ parent, ...node }) => parent ? { ...node, parent } : node),
          edges: form.edges
        } }
    });
    message.value = [result.proposal.stage === 'apply' ? 'Карта сохранена.' : 'Предложение отправлено.',
      ...result.findings.map(item => item.message)].join(' ');
    emit('saved');
  } catch (failure) {
    const data = (failure as { data?: { error?: { code?: string; message?: string; detail?: string } } }).data?.error;
    showConnectivity.value = data?.code === 'connectivity_ack_required';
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
    <div v-for="(node, i) in visibleNodes" :key="i" class="flex flex-wrap gap-2">
      <UCheckbox :model-value="selectedNodes.includes(node)" :aria-label="`Выбрать узел ${node.title || i + 1}`"
        @update:model-value="toggleNode(node, $event)" />
      <UInput v-model="node.id" aria-label="ID узла" placeholder="ID" required />
      <UInput v-model="node.title" aria-label="Название узла" placeholder="Название" required />
      <USelect v-model="node.type" :items="[...rules.nodeTypes]" aria-label="Тип узла" />
      <UInput v-model="node.parent" aria-label="Родитель" placeholder="ID группы" />
      <UInput v-model="node.description" aria-label="Описание узла" placeholder="Описание" />
      <UButton type="button" variant="ghost" @click="removeNode(form.nodes.indexOf(node))">Убрать узел</UButton>
    </div>
    <UButton type="button" variant="soft" @click="addNode">Добавить узел</UButton>
    <div v-if="selectedNodes.length >= 2" class="flex flex-wrap gap-2">
      <UInput v-model="groupId" aria-label="ID группы" placeholder="ID группы" />
      <UInput v-model="groupTitle" aria-label="Название группы" placeholder="Название группы" />
      <UInput v-model="groupDescription" aria-label="Назначение группы" placeholder="Назначение группы" />
      <UButton type="button" variant="soft" @click="groupSelection">Объединить выбранные узлы</UButton>
    </div>
    <h2 class="font-medium">Связи</h2>
    <div v-for="(edge, i) in visibleEdges" :key="i" class="flex flex-wrap gap-2">
      <UInput v-model="edge.id" aria-label="ID связи" placeholder="ID" required />
      <UInput v-model="edge.from" aria-label="Откуда" placeholder="Откуда" required />
      <UInput v-model="edge.to" aria-label="Куда" placeholder="Куда" required />
      <USelect v-model="edge.type" :items="[...rules.edgeTypes]" aria-label="Тип связи" />
      <UInput v-model="edge.description" aria-label="Описание связи" placeholder="Описание" />
      <UButton type="button" variant="ghost" @click="form.edges.splice(form.edges.indexOf(edge), 1)">Убрать связь</UButton>
    </div>
    <UButton type="button" variant="soft" @click="form.edges.push({ id: '', from: '', to: '', type: rules.edgeTypes[0] ?? '' })">Добавить связь</UButton>
    <p v-if="message" role="status">{{ message }}</p>
    <UCheckbox v-if="showConnectivity" v-model="acceptDisconnected" label="Оставить несвязанные элементы и сохранить" />
    <div class="flex gap-2">
      <UButton type="submit" :loading="busy">Сохранить</UButton>
      <UButton type="button" variant="ghost" @click="emit('cancel')">Закрыть</UButton>
      <UButton v-if="form.expected !== null" type="button" color="error" variant="soft" :disabled="busy" @click="remove">Удалить карту</UButton>
    </div>
  </form>
</template>
