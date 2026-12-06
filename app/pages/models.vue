<script setup lang="ts">
import type { OrchestrationSettings } from '~~/server/lib/orchestration';
import { reasoningEffort, reasoningEfforts } from '~~/server/lib/reasoning-effort';
// Экран администратора «Модели»: провайдеры и ключи (T-0022). Значение ключа
// сюда не приходит — только факт, что он найден; вписанный новый уходит на сервер.
interface Setting { clearKey?: boolean; id: string; label?: string; type: 'openai' | 'anthropic'; baseUrl?: string; model: string; apiKeyEnv?: string; apiKey?: string; closedData?: boolean; enabled?: boolean; hasKey?: boolean; reasoning?: ReturnType<typeof reasoningEffort> }
interface Loaded { agents?: string[]; verified?: string[]; chatHidden?: string[]; orchestration?: OrchestrationSettings; routes?: Record<string, { providerId: string; model?: string }>; providers: Setting[]; registry: Array<{ id: string; label: string; kind: string; available: boolean; reason?: string; orchestratorModel?: string }> }
const { t, locale } = useT();
const { data, refresh } = await useFetch<Loaded | { error: { message: string } }>('/api/llm/models', { ignoreResponseError: true });
const error = computed(() => (data.value && 'error' in data.value ? data.value.error.message : ''));
const providers = ref<Setting[]>([]);
watchEffect(() => { if (data.value && 'providers' in data.value) providers.value = data.value.providers.map((p) => ({ ...p })); });
const registry = computed(() => (data.value && 'registry' in data.value ? data.value.registry : []));
const checks = ref<Record<string, string>>({});
const saved = ref('');
// Таблица «вид запроса → модель»: смена модели не требует правки кода (T-0023).
const routes = ref<Array<{ kind: string; providerId: string; model: string }>>([]);
watchEffect(() => { if (data.value && 'providers' in data.value) routes.value = Object.entries(data.value.routes ?? {}).map(([kind, r]) => ({ kind, providerId: r.providerId, model: r.model ?? '' })); });
const providerIds = computed(() => ['claude-code', ...agents.value, ...providers.value.map((p) => p.id)]);
function addRoute() { routes.value.push({ kind: 'ask', providerId: 'claude-code', model: '' }); }
const routesBody = () => Object.fromEntries(routes.value.filter((r) => r.kind).map((r) => [r.kind, { providerId: r.providerId, ...(r.model ? { model: r.model } : {}) }]));
// Месячная сводка по выбранному проекту.
interface TaskRow { taskId: string; kind: string; requests: number; input: number; output: number; cacheRead: number; cacheWrite: number; estimated: number }
interface Total { requests: number; ms: number; chars: number; costUsd: number; tokens?: number; estimated?: number }
/** «≈» — только когда в сумме есть оценка по символам (R-0093); по токенам провайдера — точно. */
const money = (tot: Total) => `${tot.estimated ? '≈ ' : ''}$${tot.costUsd.toFixed(3)}${tot.tokens ? t('t83.m7.tok', { n: tot.tokens.toLocaleString(locale.value === 'ru' ? 'ru-RU' : 'en-US') }) : ''}`;
interface ProjectUsage { month: string; total: Total; byModel: Record<string, Total>; byTask?: TaskRow[] }
const props = defineProps<{ embedded?: boolean; initialSection?: 'orchestration' }>();
const section = ref<'connections' | 'orchestration' | 'usage'>(props.initialSection ?? 'connections');
const route = useRoute();
const usage = ref<ProjectUsage>();
const usageError = ref(false);
const usageLoading = ref(false);
const usageProject = computed(() => typeof route.params.id === 'string' ? route.params.id : '');
watch([section, usageProject], async ([tab, projectId], _previous, onCleanup) => {
  usage.value = undefined;
  usageError.value = false;
  usageLoading.value = false;
  if (tab !== 'usage' || !projectId) return;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  usageLoading.value = true;
  try {
    const result = await $fetch<ProjectUsage>('/api/llm/usage', { query: { projectId }, signal: controller.signal });
    if (!controller.signal.aborted) usage.value = result;
  } catch {
    if (!controller.signal.aborted) usageError.value = true;
  } finally {
    if (!controller.signal.aborted) usageLoading.value = false;
  }
});

const cliProviders = computed(() => registry.value.filter((item) => item.kind === 'agent'));
const connection = ref<'cli' | 'api'>(routes.value.find((route) => route.kind === 'ask')?.providerId.match(/^(claude-code|codex-cli|gemini-cli)$/) ? 'cli' : 'api');
const saving = ref(false);
const probe = ref<{ id: string; ok: boolean }>();
const savedChat = computed(() => data.value && 'providers' in data.value ? (data.value.routes?.ask?.providerId ?? 'claude-code') : 'claude-code');
const cliOptions = computed(() => [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex-cli', label: 'Codex CLI' },
  ...cliProviders.value.filter((item) => !['claude-code', 'codex-cli'].includes(item.id))
].map((item) => ({ ...item, status: cliProviders.value.find((entry) => entry.id === item.id) })));
const chatLabel = computed(() => cliOptions.value.find((item) => item.id === savedChat.value)?.label
  ?? (data.value && 'providers' in data.value ? data.value.providers.find((item) => item.id === savedChat.value)?.label : undefined)
  ?? savedChat.value);

async function save(verifyProviderId?: string) {
  if (saving.value) return false;
  saving.value = true;
  saved.value = '';
  probe.value = undefined;
  const outgoingRoutes = routesBody();
  try {
    const result = await $fetch<{ ok?: boolean; error?: { message: string }; verification?: { ok: boolean } }>('/api/llm/models', {
      method: 'PUT',
      body: { providers: providers.value, routes: outgoingRoutes, agents: agents.value, verifyProviderId, chatHidden: hidden.value, orchestration: orchestration.value },
      ignoreResponseError: true
    } as never).catch(() => null);
    if (result?.verification && verifyProviderId) probe.value = { id: verifyProviderId, ok: result.verification.ok };
    saved.value = probe.value ? '' : (result?.ok ? t('mod.saved') : (result?.error?.message ?? t('mod.notSaved')));
    if (result?.ok) await refresh();
    return result?.ok === true;
  } finally {
    saving.value = false;
  }
}
async function check(id: string) {
  checks.value[id] = t('mod.checking');
  const result = await $fetch<{ ok: boolean; ms?: number; failure?: { message: string } }>('/api/llm/models/check', { method: 'POST', body: { id } }).catch(() => null);
  checks.value[id] = result?.ok ? t('mod.linkOk', { ms: result.ms ?? 0 }) : (result?.failure?.message ?? t('mod.noLink'));
}

const presets = {
  openai: { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: '', type: 'openai' },
  anthropic: { id: 'anthropic', label: 'Anthropic', baseUrl: 'https://api.anthropic.com', model: '', type: 'anthropic' },
  openrouter: { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: '', type: 'openai' },
  deepseek: { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: '', type: 'openai' },
  local: { id: 'local', label: 'Local', baseUrl: 'http://localhost:11434/v1', model: '', type: 'openai' },
  custom: { id: 'custom', label: '', baseUrl: '', model: '', type: 'openai' }
} satisfies Record<string, Setting>;
const providerPreset = ref<keyof typeof presets>();
const text = (ru: string, en: string) => locale.value === 'ru' ? ru : en;
const agents = ref<string[]>([]);
watchEffect(() => {
  if (data.value && 'providers' in data.value) agents.value = [...(data.value.agents ?? [])];
});
function add(preset: keyof typeof presets) {
  const config = presets[preset];
  let suffix = preset === 'local' ? 1 : 0;
  const id = () => suffix ? `${config.id}-${suffix}` : config.id;
  while (providers.value.some((provider) => provider.id === id())) suffix++;
  providers.value.push({ ...config, id: id() });
  providerPreset.value = undefined;
}
const knownProvider = (setting: Setting) => Object.entries(presets).find(([kind, preset]) =>
  kind !== 'local' && kind !== 'custom' && setting.baseUrl === preset.baseUrl && setting.type === preset.type)?.[0];
const catalogs = ref<Record<string, string[]>>({});
const catalogStatus = ref<Record<string, string>>({});
const catalogLoading = ref('');
async function loadCatalog(setting: Setting) {
  const preset = knownProvider(setting);
  if (!preset || catalogLoading.value) return;
  const id = setting.id;
  catalogLoading.value = id;
  catalogs.value[id] = [];
  catalogStatus.value[id] = '';
  try {
    const result = await $fetch<{ models: string[] }>('/api/llm/models/catalog', {
      method: 'POST', body: { preset, key: setting.apiKey }
    } as never);
    catalogs.value[id] = result.models;
  } catch {
    catalogStatus.value[id] = text('Список недоступен. Введите имя модели вручную.', 'Catalog unavailable. Enter the model name manually.');
  } finally {
    catalogLoading.value = '';
  }
}
async function useInChat(providerId: string) {
  if (saving.value) return;
  const previousRoutes = routes.value.map((route) => ({ ...route }));
  const previousAgents = [...agents.value];
  const previousHidden = [...hidden.value];
  hidden.value = hidden.value.filter((id) => id !== providerId);
  if (providerId === 'codex-cli' && !agents.value.includes(providerId)) agents.value.push(providerId);
  const route = routes.value.find((item) => item.kind === 'ask');
  if (route) Object.assign(route, { providerId, model: '' });
  else routes.value.push({ kind: 'ask', providerId, model: '' });
  if (await save(providerId)) return;
  routes.value = previousRoutes;
  agents.value = previousAgents;
  hidden.value = previousHidden;
}

const verified = computed(() => data.value && 'providers' in data.value ? (data.value.verified ?? []) : []);
const hidden = ref<string[]>([]);
watchEffect(() => { if (data.value && 'providers' in data.value) hidden.value = [...(data.value.chatHidden ?? [])]; });

async function verifyModel(id: string, visible?: boolean) {
  if (saving.value) return;
  const previousHidden = [...hidden.value];
  const previousAgents = [...agents.value];
  if (visible === true) hidden.value = hidden.value.filter((item) => item !== id);
  if (visible === false) hidden.value = [...new Set([...hidden.value, id])];
  if (visible !== false && id === 'codex-cli' && !agents.value.includes(id)) agents.value.push(id);
  if (await save(visible === false ? undefined : id)) return;
  hidden.value = previousHidden;
  agents.value = previousAgents;
}

const inChat = (id: string) => verified.value.includes(id) && !hidden.value.includes(id);
const orchestration = ref<OrchestrationSettings>({ orchestratorId: '', executors: [] });
const effortItems = computed(() => [{ value: 'default', label: t('chat.reasoningDefault') }, ...reasoningEfforts.map((value) => ({ value, label: value }))]);
const executorReasoning = computed({
  get: () => orchestration.value.executorReasoning ?? 'default',
  set: (value: string) => {
    const effort = reasoningEffort(value);
    if (effort) orchestration.value.executorReasoning = effort;
    else delete orchestration.value.executorReasoning;
  }
});
const orchestratorReasoning = computed({
  get: () => orchestration.value.reasoning ?? 'default',
  set: (value: string) => {
    const effort = reasoningEffort(value);
    if (effort) orchestration.value.reasoning = effort;
    else delete orchestration.value.reasoning;
  }
});
watchEffect(() => {
  if (data.value && 'providers' in data.value) {
    const value = data.value.orchestration;
    orchestration.value = { ...value, orchestratorId: value?.orchestratorId ?? '', executors: (value?.executors ?? []).map((profile) => ({ ...profile })) };
  }
});
const orchestrationModels = computed(() => registry.value.filter((model) =>
  model.available && verified.value.includes(model.id) && providerIds.value.includes(model.id)));
const orchestratorSelection = computed({
  get: () => orchestration.value.orchestratorId || ':none',
  set: (value: string) => { orchestration.value.orchestratorId = value === ':none' ? '' : value; }
});
const profileFor = (id: string) => orchestration.value.executors.find((profile) => profile.providerId === id);
function toggleExecutor(id: string, enabled: boolean) {
  if (enabled && !profileFor(id)) orchestration.value.executors.push({ providerId: id, description: '' });
  if (!enabled) orchestration.value.executors = orchestration.value.executors.filter((profile) => profile.providerId !== id);
}
const orchText = computed(() => locale.value === 'ru'
  ? { title: 'Оркестрация', lead: 'Оркестратор', none: 'Не выбран', pool: 'Исполнители', empty: 'Сначала проверьте подключение модели.' }
  : { title: 'Orchestration', lead: 'Orchestrator', none: 'None selected', pool: 'Executors', empty: 'Verify a model connection first.' });
const trialExecutors = computed(() => orchestrationModels.value.filter((model) => model.kind === 'chat'));
const trialRunning = ref(false);
const trialStatus = ref('');
watch(orchestration, () => { trialStatus.value = ''; }, { deep: true });
async function runOrchestrationTrial() {
  if (trialRunning.value) return;
  trialRunning.value = true;
  trialStatus.value = '';
  try {
    const previous = data.value && 'providers' in data.value ? data.value.orchestration : undefined;
    if (JSON.stringify(previous) !== JSON.stringify(orchestration.value) && !await save()) return;
    const result = await $fetch<{ ok: boolean; orchestrator: string; executor: string; inputTokens?: number; outputTokens?: number; error?: { message: string } }>('/api/llm/models/orchestration-test', { method: 'POST', ignoreResponseError: true });
    trialStatus.value = result.error?.message ?? `${result.orchestrator} → ${result.executor} · ${locale.value === 'ru' ? 'Делегирование проверено. Ответ: 4' : 'Delegation verified. Answer: 4'}`;
    if (result.inputTokens !== undefined && result.outputTokens !== undefined) {
      trialStatus.value += ` · ${result.inputTokens} → ${result.outputTokens} ${locale.value === 'ru' ? 'ток.' : 'tokens'}`;
    }
  } catch {
    trialStatus.value = t('mod.noLink');
  } finally {
    trialRunning.value = false;
  }
}
</script>

<template>
  <UContainer class="space-y-4" :class="props.embedded ? 'px-0' : 'py-6'">
    <h1 v-if="!props.embedded" class="text-xl font-semibold">{{ t('mod.title') }}</h1>
    <p v-if="error" class="text-error">{{ error }}</p>
    <template v-else>
      <UTabs v-model="section" :content="false" :items="[
        { label: t('mod.connectionsTab'), value: 'connections' },
        { label: orchText.title, value: 'orchestration' },
        { label: t('mod.usageTab'), value: 'usage' }
      ]" />
      <p v-if="saved && section !== 'usage'" role="status" class="text-sm">{{ saved }}</p>
      <template v-if="section === 'connections'">
      <div class="flex flex-wrap items-center gap-3">
        <UTabs v-model="connection" :content="false" :items="[{ label: t('mod.apiTab'), value: 'api' }, { label: t('mod.cliTab'), value: 'cli' }]" />
        <UBadge v-if="inChat(savedChat)" variant="soft" color="neutral">{{ t('mod.currentChat', { name: chatLabel }) }}</UBadge>
      </div>
      <section v-if="connection === 'cli'" class="max-w-3xl space-y-3">
        <p class="text-sm text-muted">{{ t('mod.cliHint') }}</p>
        <div v-for="item in cliOptions" :key="item.id" class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-default p-4">
          <div>
            <h2 class="font-medium">{{ item.label }}</h2>
            <p class="text-sm text-muted">{{ item.status?.available ? t('mod.available') : (item.status ? t('mod.cliUnavailable') : t('mod.cliNotEnabled')) }}</p>
            <p v-if="probe?.id === item.id" role="status" class="flex items-center gap-1 text-sm" :class="probe.ok ? 'text-success' : 'text-error'">
              <UIcon :name="probe.ok ? 'i-lucide-check' : 'i-lucide-x'" />
              {{ t(probe.ok ? 'mod.probeOk' : 'mod.pickCli') }}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <UCheckbox :model-value="inChat(item.id)" :disabled="saving || item.status?.available === false" :label="t('mod.showInChat')"
              @update:model-value="verifyModel(item.id, $event === true)" />
            <UButton size="sm" variant="ghost" color="neutral" :disabled="saving || item.status?.available === false" @click="verifyModel(item.id)">{{ t('mod.retryProbe') }}</UButton>
          </div>
        </div>
      </section>
      <section v-else class="max-w-3xl space-y-3">
        <p class="text-sm text-muted">{{ t('mod.apiHint') }}</p>
        <div class="flex flex-wrap gap-2">
          <USelect v-model="providerPreset" :aria-label="text('Провайдер', 'Provider')" :placeholder="text('Выбрать провайдера', 'Choose provider')"
            :items="Object.entries(presets).map(([value, item]) => ({ value, label: value === 'local' ? text('Локальный сервер', 'Local server') : value === 'custom' ? text('Другой API', 'Custom API') : item.label }))" />
          <UButton icon="i-lucide-plus" :disabled="!providerPreset" @click="providerPreset && add(providerPreset)">{{ text('Добавить модель', 'Add model') }}</UButton>
        </div>
        <form v-for="(p, at) in providers" :key="p.id" class="space-y-4 rounded-lg border border-default p-4" @input="probe = undefined" @submit.prevent="useInChat(p.id)">
          <h2 class="font-medium">{{ p.label || p.id }}</h2>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField :label="t('mod.apiKey')" name="apiKey">
              <UInput v-model="p.apiKey" type="password" autocomplete="off" class="w-full" :placeholder="p.hasKey ? t('mod.keyFound') : t('mod.pasteKey')" @update:model-value="p.clearKey = false" />
            </UFormField>
            <UFormField :label="t('mod.modelId')" name="model">
              <UInput v-model.trim="p.model" required class="w-full" :color="probe?.id === p.id && !probe.ok ? 'error' : undefined" :aria-invalid="probe?.id === p.id && !probe.ok ? true : undefined" />
            </UFormField>
          </div>
          <div v-if="!knownProvider(p)" class="grid gap-3 sm:grid-cols-2">
            <UFormField :label="t('mod.baseUrl')"><UInput v-model.trim="p.baseUrl" class="w-full" /></UFormField>
            <UFormField v-if="!p.id.startsWith('local')" :label="t('mod.protocol')"><USelect v-model="p.type" :items="['openai', 'anthropic']" class="w-full" /></UFormField>
          </div>
          <div v-else class="flex flex-wrap items-center gap-2">
            <UButton type="button" variant="outline" :loading="catalogLoading === p.id" :disabled="!!catalogLoading" @click="loadCatalog(p)">{{ text('Загрузить модели', 'Load models') }}</UButton>
            <USelectMenu v-if="catalogs[p.id]?.length" v-model="p.model" :items="catalogs[p.id]" :aria-label="text('Выбрать модель', 'Choose model')" />
            <span v-if="catalogStatus[p.id]" role="status" class="text-sm text-muted">{{ catalogStatus[p.id] }}</span>
          </div>
          <UFormField v-if="knownProvider(p) === 'deepseek'" :label="t('chat.reasoningEffort')">
            <USelect :model-value="p.reasoning ?? 'default'" :items="effortItems" @update:model-value="(value) => { const effort = reasoningEffort(value); if (effort) p.reasoning = effort; else delete p.reasoning; }" />
          </UFormField>
          <details>
            <summary class="cursor-pointer text-sm text-muted">{{ t('mod.advanced') }}</summary>
            <div class="mt-3 grid gap-3 sm:grid-cols-2">
              <UFormField :label="text('Отображаемое имя', 'Display name')"><UInput v-model="p.label" class="w-full" /></UFormField>
              <UFormField :label="t('mod.keyEnv')"><UInput v-model="p.apiKeyEnv" class="w-full" /></UFormField>
              <UCheckbox v-model="p.closedData" :label="t('mod.closed')" />
              <UButton v-if="p.hasKey" size="xs" variant="ghost" color="error" @click="p.clearKey = true; p.apiKey = ''; p.hasKey = false">{{ t('t83.models.1') }}</UButton>
              <span v-if="p.clearKey" class="text-xs text-muted">{{ t('t83.models.2') }}</span>
              <UButton variant="ghost" color="neutral" @click="check(p.id)">{{ t('mod.check') }}</UButton>
              <span class="text-sm text-muted">{{ checks[p.id] }}</span>
            </div>
          </details>
          <div class="flex flex-wrap gap-2">
            <UCheckbox :model-value="inChat(p.id)" :disabled="saving || !p.model.trim()" :label="t('mod.showInChat')"
              @update:model-value="verifyModel(p.id, $event === true)" />
            <UButton size="sm" variant="ghost" color="neutral" :disabled="saving || !p.model.trim()" @click="verifyModel(p.id)">{{ t('mod.retryProbe') }}</UButton>
            <UButton type="submit" :loading="saving" :disabled="!p.model.trim()">{{ t('mod.saveAndUse') }}</UButton>
            <UButton variant="ghost" color="error" @click="providers.splice(at, 1); routes = routes.filter((route) => route.providerId !== p.id)">{{ t('mod.remove') }}</UButton>
          </div>
          <p v-if="probe?.id === p.id" role="status" class="flex items-center gap-1 text-sm" :class="probe.ok ? 'text-success' : 'text-error'">
            <UIcon :name="probe.ok ? 'i-lucide-check' : 'i-lucide-x'" />
            {{ t(probe.ok ? 'mod.probeOk' : 'mod.pickModel') }}
          </p>
        </form>
      </section>
      <details class="max-w-3xl space-y-3 rounded-lg border border-default p-4">
        <summary class="cursor-pointer font-medium">{{ t('mod.routes') }}</summary>
        <div v-for="(r, at) in routes" :key="'r' + at" class="flex flex-wrap items-center gap-2">
          <UInput v-model="r.kind" :placeholder="t('mod.kind')" />
          <USelect v-model="r.providerId" :items="providerIds" />
          <UInput v-model="r.model" :placeholder="t('mod.modelOptional')" />
          <UButton variant="ghost" color="error" @click="routes.splice(at, 1)">{{ t('mod.remove') }}</UButton>
        </div>
        <UButton variant="ghost" color="neutral" @click="addRoute">{{ t('mod.addRoute') }}</UButton>
      </details>
      </template>
      <section v-else-if="section === 'orchestration'" class="max-w-3xl space-y-3 rounded-lg border border-default p-4">
        <p v-if="!orchestrationModels.length" class="text-sm text-muted">{{ orchText.empty }}</p>
        <template v-else>
          <label class="grid gap-1 text-sm">
            {{ orchText.lead }}
            <USelect v-model="orchestratorSelection" :items="[{ label: orchText.none, value: ':none' }, ...orchestrationModels.map((model) => ({ label: [model.label, model.orchestratorModel].filter(Boolean).join(' · '), value: model.id }))]" />
          </label>
          <fieldset class="space-y-2">
            <legend class="text-sm font-medium">{{ orchText.pool }}</legend>
            <p v-if="!trialExecutors.length" class="text-sm text-muted">{{ locale === 'ru' ? 'Для пробы нужно проверенное API-подключение.' : 'Verify an API connection for the trial.' }}</p>
            <UCheckbox v-for="model in trialExecutors" :key="model.id" :label="model.label" :model-value="!!profileFor(model.id)"
              @update:model-value="toggleExecutor(model.id, $event === true)" />
          </fieldset>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField :label="t('chat.orchestratorEffort')">
              <USelect v-model="orchestratorReasoning" :items="effortItems" />
            </UFormField>
            <UFormField :label="t('chat.executorEffort')">
              <USelect v-model="executorReasoning" :items="effortItems" />
            </UFormField>
          </div>
          <p class="text-xs text-muted">{{ text('Уровни применяются к поддерживаемым моделям. Для исполнителей их можно проверить в микропробе.', 'Effort applies to supported models. Try executor effort in the setup test.') }}</p>
          <p class="text-sm text-muted">{{ locale === 'ru' ? 'Изменения сохранятся перед запуском. Оркестратор выберет исполнителя, который получит пример 2 + 2. Ожидаемый ответ — 4.' : 'Changes are saved before the test. The orchestrator selects an executor to answer 2 + 2. The expected reply is 4.' }}</p>
          <UButton variant="outline" :loading="trialRunning" :disabled="saving || !orchestration.orchestratorId || !trialExecutors.some(model => profileFor(model.id))"  @click="runOrchestrationTrial">
            {{ locale === 'ru' ? 'Проверить делегирование' : 'Test delegation' }}
          </UButton>
          <p v-if="trialStatus" role="status" class="text-sm">{{ trialStatus }}</p>
        </template>
      </section>
      <section v-else class="max-w-3xl space-y-3">
      <p v-if="!usageProject" class="text-sm text-muted">{{ t('mod.usageNoProjects') }}</p>
      <p v-if="usageLoading" role="status" class="text-sm text-muted">{{ t('mod.checking') }}</p>
      <p v-if="usageError" role="alert" class="text-sm text-error">{{ t('mod.usageError') }}</p>
      <h2 v-if="usage" class="pt-3 font-medium">{{ t('mod.spend', { month: usage.month }) }}</h2>
      <p v-if="usage" class="text-sm">{{ t('mod.requests') }}: {{ usage.total.requests }}, {{ money(usage.total) }}</p>
      <ul v-if="usage" class="text-sm text-muted">
        <li v-for="(tot, model) in usage.byModel" :key="'m' + model">{{ model }}: {{ tot.requests }} {{ t('mod.req') }}, {{ money(tot) }}</li>
      </ul>
      <template v-if="usage?.byTask?.length">
        <h2 class="pt-3 font-medium">{{ t('mod.byTask') }}</h2>
        <ul class="text-sm text-muted">
          <li v-for="row in usage.byTask" :key="row.taskId + row.kind">{{ row.estimated ? '≈ ' : '' }}{{ t('mod.taskRow', { task: row.taskId, kind: row.kind, n: row.requests, input: row.input, output: row.output, read: row.cacheRead, write: row.cacheWrite }) }}</li>
        </ul>
      </template>
      </section>
      <UButton v-if="section !== 'usage'" variant="outline" :loading="saving" @click="save()">{{ t('mod.save') }}</UButton>
    </template>
  </UContainer>
</template>
