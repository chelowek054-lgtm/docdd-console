export type MapV2Operation = 'create' | 'update' | 'delete' | 'publish-layout' | 'publish-link';
export type MapV2ReviewStage = 'initiator' | 'reviewer' | 'apply';

export function initialReviewStage(input: {
  operation: MapV2Operation;
  origin: 'human' | 'llm';
  canApplyDirectly: boolean;
}): MapV2ReviewStage {
  if (input.origin === 'llm') return 'initiator';
  if (input.operation === 'publish-layout') return 'reviewer';
  return input.canApplyDirectly ? 'apply' : 'reviewer';
}

export function afterInitiatorReview(canApplyDirectly: boolean, operation: MapV2Operation): MapV2ReviewStage {
  return canApplyDirectly && operation !== 'publish-layout' ? 'apply' : 'reviewer';
}
