<script setup lang="ts">
import { comparison, missing, options, roles, states, studyLabels, type Facts, type Field, type Values } from '~~/server/lib/maps-v2/domain/facts';

const props = defineProps<{ item: Facts; fields: Field[]; scope: 'узел' | 'связь'; edit?: boolean; saved?: number }>();
const records = inject<Ref<Record<string, string>>>('mapRecordStates', ref({}));
const local = computed(() => props.item);
const left = ref(0);
const right = ref(1);
const studies = computed(() => local.value.studies ?? []);
const pair = computed(() => [studies.value[left.value], studies.value[right.value]]);
const groups = computed(() => {
  const ordinary = props.fields.filter(f => f.scope === props.scope || (props.scope === 'связь' && f.scope === 'модель'));
  return [{ title: 'Поля', values: local.value.values ?? {}, fields: ordinary },
    ...(local.value.observations ?? []).map((values, i) => ({ title: 'Замер ' + (i + 1), values, fields: props.fields.filter(f => f.scope === 'наблюдение') }))];
});
function cell(row: Values, field: Field, index: number) {
  if (!index) local.value.values ??= row;
  return row[field.key] ??= { value: '', unit: field.unit };
}
function setState(values: Values, field: Field, index: number, state: string) {
  const target = cell(values, field, index);
  target.state = state;
  if (state) target.value = '';
}
function setValue(values: Values, field: Field, index: number, value: string) {
  const target = cell(values, field, index);
  target.value = value;
  target.unit = field.unit;
}
function unknown(values: Values) {
  return Object.entries(values).filter(([key]) => !props.fields.some(f => f.key === key));
}
</script>

<template>
  <div v-if="edit || item.values || item.observations?.length || studies.length" class="my-3 min-w-0 space-y-3 text-sm">
    <template v-for="(row, index) in groups" :key="index">
      <section v-if="row.fields.length || unknown(row.values).length" class="space-y-2 rounded-lg bg-elevated p-3">
        <h4 class="font-semibold">{{ row.title }}</h4>
        <template v-for="f in row.fields" :key="f.key">
          <div v-if="edit || f.visible" class="grid gap-1">
            <span class="text-xs text-muted">{{ f.label }}{{ f.required ? ' *' : '' }} {{ f.unit }}</span>
            <template v-if="edit && (!index || index > (saved ?? 0))">
              <select class="rounded border border-default bg-default p-1" :aria-label="'Состояние ' + f.label" :value="row.values[f.key]?.state || ''"
                @change="setState(row.values, f, index, ($event.target as HTMLSelectElement).value)">
                <option value="">Значение</option><option v-for="s in missing" :key="s">{{ s }}</option>
              </select>
              <template v-if="!row.values[f.key]?.state">
                <USelect :size="mapControlSize" v-if="f.type === 'выбор' || f.type === 'да/нет'" :aria-label="f.label" :items="f.type === 'выбор' ? options(f) : ['да', 'нет']"
                  :model-value="row.values[f.key]?.value ?? ''" @update:model-value="setValue(row.values, f, index, String($event))" />
                <UInput :size="mapControlSize" v-else :aria-label="f.label" :type="f.type === 'дата' ? 'date' : 'text'" :placeholder="f.type === 'диапазон' ? '1..5' : f.type"
                  :model-value="row.values[f.key]?.value ?? ''" @update:model-value="setValue(row.values, f, index, String($event))" />
              </template>
            </template>
            <span v-else class="wrap-anywhere">{{ row.values[f.key]?.state || row.values[f.key]?.value || '—' }}</span>
          </div>
        </template>
        <UInput :size="mapControlSize" v-if="edit && row.fields.some(f => f.scope === 'модель')" placeholder="Основание или допущение"
          :model-value="row.values.basis?.value ?? ''" @update:model-value="(local.values ??= {}).basis = { value: String($event) }" />
        <details v-if="unknown(row.values).length">
          <summary>Другие поля источника</summary>
          <p v-for="[key, value] in unknown(row.values)" :key="key">{{ key }} · {{ value.state || value.value }} {{ value.unit }}</p>
        </details>
      </section>
    </template>
    <UButton v-bind="mapButtonProps" v-if="edit && fields.some(f => f.scope === 'наблюдение')" type="button" variant="soft" @click="(local.observations ??= []).push({})">Добавить замер</UButton>
    <template v-if="edit">
      <details v-for="(study, i) in studies" :key="i" class="space-y-2">
        <summary>Исследование {{ i + 1 }} · {{ study.outcome }}</summary>
        <div class="grid gap-2 sm:grid-cols-2">
          <label v-for="(label, key) in studyLabels" :key="key" class="grid gap-1">{{ label }}
            <USelect :size="mapControlSize" v-if="key === 'relation'" v-model="study.relation" :items="roles" />
            <USelect :size="mapControlSize" v-else-if="key === 'status'" v-model="study.status" :items="states" />
            <UInput :size="mapControlSize" v-else v-model="study[key]" :type="key === 'date' ? 'date' : 'text'" />
          </label>
        </div>
      </details>
      <UButton v-bind="mapButtonProps" type="button" variant="soft" @click="(local.studies ??= []).push({ status: 'гипотеза', relation: 'даёт контекст' })">Добавить исследование</UButton>
    </template>
    <section v-else-if="studies.length" class="space-y-2">
      <h4 class="font-semibold">Исследования · {{ studies.length }}</h4>
      <template v-if="studies.length > 1">
        <select v-for="side in [0, 1]" :key="side" class="w-full rounded border border-default bg-default p-2" :aria-label="'Работа ' + (side + 1)"
          :value="side ? right : left" @change="side ? right = Number(($event.target as HTMLSelectElement).value) : left = Number(($event.target as HTMLSelectElement).value)">
          <option v-for="(s, i) in studies" :key="i" :value="i" :disabled="i === (side ? left : right)">{{ s.outcome }} · {{ s.doi }}</option>
        </select>
        <p v-if="pair[0] && pair[1]" class="rounded-lg border border-default p-2">{{ comparison(pair[0], pair[1]) }}</p>
      </template>
      <div v-for="(label, key) in studyLabels" :key="key" class="border-t border-default pt-1">
        <div class="text-xs text-muted">{{ label }}</div>
        <div class="grid auto-cols-fr grid-flow-col gap-2 wrap-anywhere">
          <template v-for="(s, i) in pair" :key="i">
            <a v-if="s && key === 'doi'" :href="'https://doi.org/' + s.doi" target="_blank" rel="noopener noreferrer" class="underline">{{ s.doi }}</a>
            <span v-else-if="s && key === 'basis' && s.basis && records[s.basis]">{{ s.basis }} · {{ records[s.basis] === 'approved' ? 'подтверждён' : records[s.basis] === 'draft' ? 'черновик' : records[s.basis] }}</span>
            <span v-else-if="s">{{ s[key] || '—' }}</span>
          </template>
        </div>
      </div>
    </section>
  </div>
</template>
