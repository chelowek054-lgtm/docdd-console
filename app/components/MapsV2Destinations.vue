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
        ...(kind.value === 'node' && { targetNode: target.value }),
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
        <span class="text-xs text-muted">{{ item.title }}</span>
        <span v-if="item.query?.revision" class="block text-xs">Версия {{ item.query.revision }}</span>
      </span>
    </NuxtLink>
  </section>
  <details v-if="editor?.options().length" :key="at" class="mt-3 text-sm">
    <summary class="cursor-pointer font-medium">Добавить переход</summary>
    <form class="mt-3 grid gap-2 rounded-lg border border-default p-3" @submit.prevent="submit">
      <UInput v-model.trim="label" required maxlength="160" placeholder="Зачем переходить" aria-label="Подпись перехода" />
      <select v-model="kind" class="rounded border border-default bg-default p-2" aria-label="Тип цели" @change="target = ''">
        <option value="map">Карта</option><option value="node">Узел</option>
        <option value="edge">Связь</option><option value="record">Документ</option>
      </select>
      <template v-if="kind !== 'record'">
        <select v-model="map" required class="min-w-0 rounded border border-default bg-default p-2" aria-label="Целевая карта">
          <option value="" disabled>Выберите карту</option>
          <option v-for="item in editor.options()" :key="item.id" :value="item.id">{{ item.title }}</option>
        </select>
        <UInput v-model.number="version" type="number" min="1" placeholder="Версия · по умолчанию текущая" aria-label="Закрепить версию" />
      </template>
      <UInput v-if="kind !== 'map'" v-model.trim="target" required :placeholder="kind === 'record' ? 'D-0016' : 'ID элемента'" aria-label="ID цели" />
      <UInput v-if="editor.reviewerRequired()" v-model.trim="reviewer" required placeholder="Логин проверяющего" aria-label="Проверяющий" />
      <UButton type="submit" :loading="busy">{{ editor.reviewerRequired() ? 'На проверку' : 'Опубликовать' }}</UButton>
      <p role="status">{{ message }}</p>
    </form>
  </details>
</template>
