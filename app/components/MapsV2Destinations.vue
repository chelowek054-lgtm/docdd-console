<script setup lang="ts">
import type { Destination } from '~~/server/lib/maps-v2/application/destinations';

import { linkEditorKey } from '~/utils/map-link-editor';

const editor = inject(linkEditorKey, undefined);
const props = defineProps<{ links: Destination[]; at: string }>();
const route = useRoute();
const groups = computed(() => Object.entries(Object.groupBy(props.links.filter(link => link.at === props.at), link => link.section)));
const kind = ref('map');
const map = ref('');
const target = ref('');
const label = ref('');
const reviewer = ref('');
const version = ref<number>();
const candidates = ref<{ id: string; title: string }[]>([]);
watch([kind, map, version], async ([mode, selected, revision], _, cleanup) => {
  candidates.value = [];
  if (mode !== 'shared' || !selected) return;
  target.value = '';
  const controller = new AbortController();
  cleanup(() => controller.abort());
  try {
    const url = '/api/projects/' + encodeURIComponent(String(route.params.id)) + '/maps-v2/' + encodeURIComponent(selected);
    const result = await $fetch<{ nodes: { id: string; title: string }[] }>(url, {
      query: { view: 'concepts', revision: revision || undefined }, signal: controller.signal
    });
    if (!controller.signal.aborted) candidates.value = result.nodes;
  } catch {
    if (!controller.signal.aborted) message.value = 'Не удалось получить понятия этой версии';
  }
});
const busy = ref(false);
const message = ref('');
watch(() => props.at, () => {
  map.value = target.value = label.value = reviewer.value = message.value = '';
  version.value = undefined;
});
async function submit() {
  if (!editor || busy.value) return;
  busy.value = true;
  message.value = '';
  try {
    const applied = await editor.publish({
      label: label.value, reviewer: reviewer.value,
      ...(props.at.startsWith('node:') && { node: props.at.slice(5) }),
      ...(props.at.startsWith('edge:') && { edge: props.at.slice(5) }),
      ...(kind.value === 'record' ? { record: target.value } : {
        map: map.value, revision: version.value || undefined,
        ...(['node', 'shared'].includes(kind.value) && { targetNode: target.value, shared: kind.value === 'shared' }),
        ...(kind.value === 'edge' && { targetEdge: target.value })
      })
    });
    message.value = applied ? 'Переход опубликован' : 'Отправлено на проверку';
    label.value = '';
  } catch {
    message.value = 'Проверьте адрес, права и актуальность версии карты.';
  } finally { busy.value = false; }
}
</script>

<template>
  <section v-for="[section, items] in groups" :key="section" class="mt-4 space-y-2 border-t border-default pt-3">
    <h4 class="text-xs font-semibold tracking-wide text-muted">{{ section }}</h4>
    <NuxtLink v-for="(item, i) in items" :key="i"
      :to="item.record ? '/projects/' + encodeURIComponent(String(route.params.id)) + '/records/' + item.record : { query: item.query }"
      class="flex items-start gap-2 rounded-lg border border-default bg-elevated p-3 text-sm hover:bg-accented">
      <UIcon :name="item.record ? 'i-lucide-book-open' : 'i-lucide-waypoints'" class="mt-0.5 size-4 shrink-0" />
      <span class="min-w-0 wrap-anywhere">
        <strong class="block">{{ item.label }}</strong>
        <span v-if="item.owner" class="block text-xs font-medium">Определение владельца</span>
        <span class="text-xs text-muted">{{ item.title }}</span>
        <span v-if="item.owner" class="mt-2 block">{{ item.owner.description }}</span>
        <span v-if="item.query?.revision"  class="block text-xs">Версия {{ item.query.revision }}</span>
      </span>
    </NuxtLink>
    <template v-for="(item, i) in items" :key="'owner'+i">
      <MapsV2Facts v-if="item.owner" :item="item.owner" :fields="item.owner.fields" scope="узел" />
    </template>
  </section>
  <details v-if="editor?.options().length" :key="at" class="text-sm">
    <summary class="map-summary">Добавить переход</summary>
    <form class="mt-3 grid gap-2 rounded-lg border border-default p-3" @submit.prevent="submit">
      <UInput :size="mapControlSize" v-model.trim="label" required maxlength="160" placeholder="Зачем переходить" aria-label="Подпись перехода" />
      <select v-model="kind" class="rounded-md border border-default bg-default px-2 py-1 text-xs" aria-label="Тип цели" @change="target = ''">
        <option value="map">Карта</option><option value="node">Узел</option>
        <option v-if="at.startsWith('node:')" value="shared">Общее определение</option><option value="edge">Связь</option><option value="record">Документ</option>
      </select>
      <template v-if="kind !== 'record'">
        <select v-model="map" required class="min-w-0 rounded-md border border-default bg-default px-2 py-1 text-xs" aria-label="Целевая карта">
          <option value="" disabled>Выберите карту</option>
          <option v-for="item in editor.options()" :key="item.id" :value="item.id">{{ item.title }}</option>
        </select>
        <UInput :size="mapControlSize" v-model.number="version" type="number" min="1" placeholder="Версия · по умолчанию текущая" aria-label="Закрепить версию" />
      </template>
      <select v-if="kind === 'shared'" v-model="target" required aria-label="Исходное понятие" class="min-w-0 rounded-md border border-default bg-default px-2 py-1 text-xs">
        <option value="" disabled>Выберите исходное понятие</option>
        <option v-for="node in candidates" :key="node.id" :value="node.id">{{ node.title }} · {{ node.id }}</option>
      </select>
      <UInput :size="mapControlSize" v-else-if="kind !== 'map'"  v-model.trim="target" required :placeholder="kind === 'record' ? 'D-0016' : 'ID элемента'" aria-label="ID цели" />
      <UInput :size="mapControlSize" v-if="editor.reviewerRequired()" v-model.trim="reviewer" required placeholder="Логин проверяющего" aria-label="Проверяющий" />
      <UButton v-bind="mapButtonProps" type="submit" :loading="busy">{{ editor.reviewerRequired() ? 'На проверку' : 'Опубликовать' }}</UButton>
      <p role="status">{{ message }}</p>
    </form>
  </details>
</template>
