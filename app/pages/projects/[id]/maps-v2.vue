<script setup lang="ts">
import type { readMapV2Slice } from '~~/server/lib/maps-v2/application/read-slice';

type Slice = NonNullable<ReturnType<typeof readMapV2Slice>>;
interface Entry { id: string; title: string; kind: string }
const route = useRoute();
const base = computed(() => `/api/projects/${encodeURIComponent(String(route.params.id))}/maps-v2`);
const { data: index, status: listStatus, error: listError } = useFetch<{ maps: Entry[] }>(base);
const active = computed(() => {
  const maps = index.value?.maps ?? [];
  return maps.find(map => map.id === route.query.map) ?? maps.find(map => map.kind === 'strategic') ?? maps[0];
});
const group = computed(() => typeof route.query.group === 'string' ? route.query.group : undefined);
const slice = shallowRef<Slice>();
const selected = ref('');
const loading = ref(false);
const error = ref('');
const detail = computed(() => [...(slice.value?.nodes ?? []), ...(slice.value?.outside ?? [])].find(node => node.id === selected.value));

watch([base, active, group], async ([url, map, scope], _, onCleanup) => {
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  slice.value = undefined;
  selected.value = '';
  error.value = '';
  loading.value = Boolean(map);
  if (!map) return;
  try {
    const response = await $fetch<{ slice: Slice }>(`${url}/${encodeURIComponent(map.id)}`, { query: { group: scope }, signal: controller.signal });
    if (!controller.signal.aborted) slice.value = response.slice;
  } catch {
    if (!controller.signal.aborted) error.value = 'Не удалось прочитать карту или группу.';
  } finally {
    if (!controller.signal.aborted) loading.value = false;
  }
}, { immediate: true });
</script>

<template>
  <section class="space-y-4">
    <h1 class="text-xl font-semibold">Карты V2</h1>
    <nav v-if="index?.maps.length" aria-label="Карты проекта" class="flex flex-wrap gap-2">
      <UButton v-for="map in index.maps" :key="map.id" :to="{ query: { map: map.id } }"
        :variant="map.id === active?.id ? 'solid' : 'outline'">{{ map.title }}</UButton>
    </nav>
    <p v-if="listError || error" role="alert">{{ error || 'Не удалось получить список карт.' }}</p>
    <p v-else-if="listStatus === 'pending' || loading">Загрузка карты…</p>
    <p v-else-if="!active">Карты V2 ещё не созданы.</p>
    <template v-if="active && slice">
      <nav aria-label="Путь к группе" class="flex flex-wrap gap-2">
        <UButton :to="{ query: { map: active.id } }" variant="ghost">{{ active.title }}</UButton>
        <UButton v-for="item in slice.trail" :key="item.id" :to="{ query: { map: active.id, group: item.id } }" variant="ghost">{{ item.title }}</UButton>
      </nav>
      <MapsV2Canvas :slice="slice" :kind="active.kind" :map-id="'maps-v2:' + active.id" :view-id="group ?? 'root'"
        @select="selected = $event" @open="navigateTo({ query: { map: active.id, group: $event } })" />
      <aside v-if="detail" class="rounded-lg border border-default p-3">
        <h2 class="font-medium">{{ detail.title }}</h2>
        <p>{{ detail.description }}</p>
        <UButton v-if="slice.nodes.some(node => node.id === detail?.id && node.expandable)"
          :to="{ query: { map: active.id, group: detail.id } }" variant="soft">Открыть группу</UButton>
      </aside>
    </template>
  </section>
</template>
