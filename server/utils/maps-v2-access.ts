import type { H3Event } from 'h3';

import { authEnabled } from './auth';

/** Project membership is checked by the authentication middleware first. */
export function canReadMapsV2(event: H3Event): boolean {
  const user = event.context['user'] as { admin?: boolean; roles?: string[] } | undefined;
  return !authEnabled() || user?.admin === true || user?.roles?.includes('architect') === true;
}
