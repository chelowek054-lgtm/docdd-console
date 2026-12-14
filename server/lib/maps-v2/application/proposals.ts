import { lintMapV2, type MapV2Finding, type MapV2TemplateRules } from '../domain/graph';
import { afterInitiatorReview, initialReviewStage, type MapV2Operation, type MapV2ReviewStage } from '../domain/review';
import type { MapV2Revision } from '../infrastructure/files';

type Draft = Omit<MapV2Revision, 'revision'>;

export interface MapV2Proposal {
  id: string;
  operation: MapV2Operation;
  baseRevision: number | null;
  author: string;
  reviewer?: string;
  link?: import('./destinations').ViewLink;
  stage: MapV2ReviewStage;
  draft: Draft;
}

export function prepareMapV2Proposal(
  input: Omit<MapV2Proposal, 'stage'>,
  rules: MapV2TemplateRules,
  origin: 'human' | 'llm',
  canApplyDirectly: boolean
): { proposal: MapV2Proposal | null; findings: MapV2Finding[] } {
  const stage = initialReviewStage({ operation: input.operation, origin, canApplyDirectly });
  const findings = input.operation === 'create' || input.operation === 'update'
    ? lintMapV2(input.draft.graph, rules, input.operation, input.draft.childLimit)
    : [];
  if ((stage === 'reviewer' || (stage === 'initiator' && (!canApplyDirectly || input.operation === 'publish-layout')))
      && (!input.reviewer || input.reviewer === input.author)) {
    findings.push({ code: 'reviewer_required', severity: 'error', path: '/reviewer', message: 'Выберите другого уполномоченного проверяющего' });
  }
  return { proposal: findings.some(item => item.severity === 'error') ? null : { ...input, stage }, findings };
}

/** The caller authenticates the user and supplies permissions from the server. */
export function acceptMapV2Proposal(proposal: MapV2Proposal, input: {
  actor: string;
  currentRevision: number | null;
  viewedProposal: string;
  canApply: boolean;
}): { ok: true; stage: MapV2ReviewStage } | { ok: false; code: 'stale' | 'forbidden' | 'invalid_stage' } {
  if (input.currentRevision !== proposal.baseRevision || input.viewedProposal !== proposal.id) return { ok: false, code: 'stale' };
  if (proposal.stage === 'initiator') {
    if (proposal.author !== input.actor) return { ok: false, code: 'forbidden' };
    const stage = afterInitiatorReview(input.canApply, proposal.operation);
    if (stage === 'reviewer' && (!proposal.reviewer || proposal.reviewer === input.actor)) return { ok: false, code: 'forbidden' };
    return { ok: true, stage };
  }
  if (proposal.stage === 'reviewer') {
    return proposal.reviewer === input.actor && input.canApply && proposal.author !== input.actor
      ? { ok: true, stage: 'apply' }
      : { ok: false, code: 'forbidden' };
  }
  return { ok: false, code: 'invalid_stage' };
}
