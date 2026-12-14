import { defineEventHandler, getRouterParam } from 'h3';

import { mapV2Files } from '../../../../../lib/maps-v2';
import { fail } from '../../../../../utils/http';
import { mapsV2Access } from '../../../../../utils/maps-v2-access';
import { findProject } from '../../../../../utils/projects';

export default defineEventHandler(async (event) => {
  const project = await findProject(getRouterParam(event, 'id') ?? '');
  if (!project) return fail(event, 404, 'project_not_found', 'Проект не найден');
  const access = mapsV2Access(event, project.root);
  const files = mapV2Files(project.root);
  const proposals = files.listProposals().filter(proposal => proposal.stage !== 'apply'
    && (!proposal.link || !('map' in proposal.link.to) || access.allows(proposal.link.to.map, 'read'))
    && ((proposal.author === access.login && (proposal.operation === 'create'
      ? access.canCreate : access.allows(proposal.draft.id, 'read')))
      || (proposal.reviewer === access.login && access.senior)));
  return { proposals: proposals.map(proposal => {
    const before = files.read(proposal.draft.id);
    const stale = (before?.revision ?? null) !== proposal.baseRevision;
    return { proposal, before: stale ? null : before, stale };
  }) };
});
