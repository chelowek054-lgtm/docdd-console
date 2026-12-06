import { verifiedChatModels } from '../project-chat/models';
import type { LlmSettings } from '../../utils/llm-settings';
import { reasoningEffort, type ReasoningEffort } from '../reasoning-effort';

export const codexOrchestratorModel = 'gpt-6.2-sol';

export interface ExecutorProfile {
  providerId: string;
  description: string;
  tokenLimit?: number;
}

export interface OrchestrationSettings {
  orchestratorId: string;
  executors: ExecutorProfile[];
  reasoning?: ReasoningEffort;
  executorReasoning?: ReasoningEffort;
}

export function orchestrationSettings(settings: LlmSettings, raw: unknown = settings.orchestration): OrchestrationSettings {
  const allowed = new Set(verifiedChatModels(settings).filter((id) =>
    id === 'claude-code' ||
    (Array.isArray(settings.agents) && settings.agents.includes(id)) ||
    settings.providers.some((provider) => provider.id === id && provider.enabled !== false)));
  const value = raw && typeof raw === 'object' ? raw as Partial<OrchestrationSettings> : {};
  const orchestratorId = typeof value.orchestratorId === 'string' && allowed.has(value.orchestratorId) ? value.orchestratorId : '';
  const profiles = new Map<string, ExecutorProfile>();
  for (const profile of Array.isArray(value.executors) ? value.executors : []) {
    if (!profile || !allowed.has(profile.providerId)) continue;
    const description = typeof profile.description === 'string' ? profile.description.trim().slice(0, 400) : '';
    const limit = profile.tokenLimit;
    profiles.set(profile.providerId, {
      providerId: profile.providerId,
      description,
      ...(typeof limit === 'number' && Number.isSafeInteger(limit) && limit > 0 ? { tokenLimit: limit } : {})
    });
  }
  const effort = reasoningEffort(value.reasoning);
  const executorEffort = reasoningEffort(value.executorReasoning);
  return { orchestratorId, executors: [...profiles.values()], ...(effort ? { reasoning: effort } : {}),
    ...(executorEffort ? { executorReasoning: executorEffort } : {}) };
}
