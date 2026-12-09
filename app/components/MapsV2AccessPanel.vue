<script setup lang="ts">
import type { MapV2Grant } from '~~/server/lib/maps-v2/infrastructure/files';

const props = defineProps<{ projectId: string }>();
const base = computed(() => `/api/projects/${encodeURIComponent(props.projectId)}/maps-v2`);
const { data, refresh } = useFetch<{
  users: string[];
  grants: MapV2Grant[];
  maps: { id: string; title: string; deletedAt?: string; actor: string; revision: number }[];
}>(() => `${base.value}/access`, { server: false });
const login = ref('');
const form = ref<MapV2Grant>();
const message = ref('');
const busy = ref(false);
const rights = [
  { key: 'read', label: 'Чтение' }, { key: 'edit', label: 'Редактирование' }, { key: 'delete', label: 'Удаление' }
] as const;
watch([login, () => props.projectId], ([value, project], old) => {
  if (old && old[1] !== project) { login.value = ''; form.value = undefined; return; }
  const grant = data.value?.grants.find(item => item.login === value);
  form.value = value ? { login: value, create: grant?.create ?? false,
    maps: Object.fromEntries(Object.entries(grant?.maps ?? {}).map(([id, entries]) => [id, [...entries]])) } : undefined;
});
function toggle(id: string, right: typeof rights[number]['key'], checked: boolean | 'indeterminate') {
  if (!form.value) return;
  const entries = form.value.maps[id] ?? [];
  form.value.maps[id] = checked === true ? [...new Set([...entries, right])] : entries.filter(item => item !== right);
}
async function write(path: string, method: 'PUT' | 'POST', body: object) {
  busy.value = true;
  message.value = '';
  try {
    await $fetch(`${base.value}/${path}`, { method, body });
    await refresh();
    message.value = 'Изменения сохранены.';
  } catch (error) {
    message.value = (error as { data?: { error?: { message?: string } } }).data?.error?.message ?? 'Не удалось сохранить изменения.';
  } finally { busy.value = false; }
}
</script>

<template>
  <section v-if="data" class="space-y-3">
    <h2 class="font-medium">Доступ к картам V2</h2>
    <UFormField v-if="data.users.length" label="Участник проекта">
      <USelect v-model="login" :items="data.users" />
    </UFormField>
    <p v-else class="text-sm text-muted">В команде проекта пока нет участников.</p>
    <template v-if="form">
      <UCheckbox v-model="form.create" label="Создавать карты в этом проекте" />
      <div v-for="map in data.maps.filter(item => !item.deletedAt)" :key="map.id" class="flex flex-wrap gap-3">
        <span>{{ map.title }}</span>
        <UCheckbox v-for="right in rights" :key="right.key" :label="right.label"
          :model-value="form.maps[map.id]?.includes(right.key) ?? false" @update:model-value="toggle(map.id, right.key, $event)" />
      </div>
      <UButton :loading="busy" @click="write('access', 'PUT', form!)">Сохранить права</UButton>
    </template>
    <div v-if="data.maps.some(item => item.deletedAt)" class="space-y-2">
      <h3 class="font-medium">Удалённые карты</h3>
      <div v-for="map in data.maps.filter(item => item.deletedAt)" :key="map.id" class="flex flex-wrap items-center gap-2">
        <span>{{ map.title }} · {{ map.actor }} · {{ map.deletedAt }}</span>
        <UButton variant="soft" :loading="busy" @click="write('restore', 'POST', { id: map.id, expected: map.revision })">Восстановить</UButton>
      </div>
    </div>
    <p v-if="message" role="status">{{ message }}</p>
  </section>
</template>
