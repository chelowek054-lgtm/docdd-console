<script setup lang="ts">
import { factErrors, fieldTypes, scopes, type Field } from '~~/server/lib/maps-v2/domain/facts';
import type { MapV2Graph } from '~~/server/lib/maps-v2/domain/graph';

const fields = defineModel<Field[]>({ required: true });
const props = defineProps<{ graph: MapV2Graph; original: Field[] }>();
const presets = {
  'Замер среды': [['oxygen', 'Кислород', 'число', 'мг/л'], ['depth', 'Глубина', 'число', 'м'], ['temperature', 'Температура', 'число', '°C'], ['method', 'Метод', 'текст', ''], ['day', 'Дата', 'дата', '']],
  'Условия исследования': [['species', 'Вид', 'текст', ''], ['stage', 'Стадия', 'текст', ''], ['limits', 'Границы применимости', 'текст', '']]
} as const;
function add(key = '', label = '', type: Field['type'] = 'текст', unit = '', scope: Field['scope'] = 'узел') {
  if (key && fields.value.some(f => f.key === key)) return;
  fields.value.push({ key, label, type, scope, unit, required: false, visible: true, choices: '' });
}
const rows = computed(() => [...props.graph.nodes, ...props.graph.edges].flatMap(item => [item.values, ...item.observations ?? []]));
function examples(key: string) {
  return rows.value.flatMap(row => row?.[key] ? [row[key].state || row[key].value + ' ' + (row[key].unit ?? '')] : []);
}
const problems = computed(() => [
  ...props.graph.nodes.flatMap(n => factErrors(n, fields.value, 'узел').map(message => n.title + ' · ' + message)),
  ...props.graph.edges.flatMap(e => factErrors(e, fields.value, 'связь').map(message => e.id + ' · ' + message))
]);
</script>

<template>
  <section class="space-y-3 rounded-lg border border-default p-3">
    <h3 class="font-semibold">Данные и наблюдения</h3>
    <div class="flex flex-wrap gap-2">
      <UButton v-bind="mapButtonProps" v-for="(preset, name) in presets" :key="name" type="button" variant="soft"
        @click="preset.forEach(([key, label, type, unit]) => add(key, label, type, unit, name === 'Замер среды' ? 'наблюдение' : 'связь'))">{{ name }}</UButton>
      <UButton v-bind="mapButtonProps" type="button" variant="outline" @click="add()">Добавить поле</UButton>
    </div>
    <div v-for="(field, i) in fields" :key="i" class="flex flex-wrap items-center gap-2 border-t border-default pt-2">
      <UInput :size="mapControlSize" v-model.trim="field.key" required placeholder="Ключ" aria-label="Ключ поля" :readonly="original.some(f => f.key === field.key) && !!examples(field.key).length" />
      <UInput :size="mapControlSize" v-model.trim="field.label" required placeholder="Название поля" aria-label="Название поля" />
      <USelect :size="mapControlSize" v-model="field.scope" :items="[...scopes]" aria-label="Область поля" />
      <USelect :size="mapControlSize" v-model="field.type" :items="[...fieldTypes]" aria-label="Тип данных" />
      <UInput :size="mapControlSize" v-model.trim="field.unit" placeholder="Единица" aria-label="Единица" />
      <UInput :size="mapControlSize" v-if="field.type === 'выбор'" v-model="field.choices" required placeholder="А | Б | В" aria-label="Варианты" />
      <UCheckbox v-model="field.required" label="Обязательно" />
      <UCheckbox v-model="field.visible" label="Показывать" />
      <UButton v-bind="mapButtonProps" type="button" variant="ghost" @click="fields.splice(i, 1)">Убрать поле</UButton>
      <p v-if="examples(field.key).length" class="w-full text-xs text-muted">Значений {{ examples(field.key).length }} · {{ examples(field.key).slice(0, 3).join(', ') }} · при удалении поля сохраняются в других полях</p>
    </div>
    <div v-if="problems.length" role="alert" class="rounded border border-warning p-2">
      Несовместимых значений или пропусков · {{ problems.length }}
      <p v-for="(problem, i) in problems" :key="i">{{ problem }}</p>
    </div>
  </section>
</template>
