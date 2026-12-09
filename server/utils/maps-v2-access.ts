import type { H3Event } from 'h3';

import { authEnabled } from './auth';
import { mapV2Files } from '../lib/maps-v2';

/** Project membership is checked by the authentication middleware first. */
export function canReadMapsV2(event: H3Event): boolean {
  const user = event.context['user'] as { admin?: boolean; roles?: string[] } | undefined;
  return !authEnabled() || user?.admin === true || user?.roles?.includes('architect') === true;
}

export function mapsV2Access(event: H3Event, root: string) {
  const user = event.context['user'] as { login?: string; agent?: boolean } | undefined;
  const login = user?.login ?? 'local';
  const senior = canReadMapsV2(event);
  const grant = mapV2Files(root).grants().find(item => item.login === login);
  return {
    login, senior, agent: user?.agent === true,
    canCreate: senior || grant?.create === true,
    allows: (id: string, right: 'read' | 'edit' | 'delete') => senior || (grant && Object.hasOwn(grant.maps, id) && grant.maps[id]?.includes(right)) === true
  };
}
