import { expect, it } from 'vitest';
import { buildOverview, overviewCapabilities, releaseScope } from '../server/lib/overview';
import { parseRecord } from '../server/lib/parse';
import { recordTemplate } from '../server/lib/scaffold';
import type { IndexRecord, VerificationOutcome } from '../server/lib/types';

const record = (id: string, type: IndexRecord['type'], status: string, links: IndexRecord['links'] = {}): IndexRecord =>
  ({ id, type, status, links, title: id } as IndexRecord);

it('keeps the planned scope when creating a release before shipment', () => {
  const scope = releaseScope({ tasks: ['T-0001'], requirements: ['R-0001'] })!;
  const markdown = recordTemplate({
    id: 'L-0001', type: 'release', title: 'Release', today: '2026-12-03', kind: '1.0.1', releaseScope: scope
  });
  const parsed = parseRecord(markdown, { path: 'docs/development/releases/L-0001-release.md' });
  expect(parsed).toMatchObject({ ok: true, record: { status: 'draft', data: { scope } } });
  expect(markdown).not.toContain('ships:');
});

it('counts active planned work and all outcomes before shipment', () => {
  const checks = Array.from({ length: 16 }, (_, i) => record(`V-${i}`, 'verification', 'approved', { verifies: ['R-done'] }));
  const outcomes = Object.fromEntries(checks.map(({ id }, i) => [id, {
    state: i < 10 ? 'passed' : 'blocked', runner: 'fixture', at: '2026-12-03'
  } satisfies VerificationOutcome]));
  const records = [
    ...checks, record('V-future', 'verification', 'approved', { verifies: ['R-future'] }),
    record('R-done', 'requirement', 'approved'), record('R-open', 'requirement', 'approved'),
    record('R-legacy', 'requirement', 'legacy'), record('R-deferred', 'requirement', 'deferred'),
    record('R-future', 'requirement', 'approved'),
    record('T-done', 'task', 'done', { implements: ['R-done'] }),
    record('T-open', 'task', 'backlog', { implements: ['R-open'] })
  ];
  const scope = releaseScope({ tasks: ['T-done', 'T-open'], requirements: ['R-legacy', 'R-deferred'] })!;
  const overview = buildOverview(records, outcomes, [], undefined, scope);
  expect(overview.requirements).toMatchObject({ total: 2, inWork: 1 });
  expect(overview.tasks).toMatchObject({ done: 1, total: 2 });
  expect(overview.checks).toMatchObject({ done: 10, total: 16, percent: 63, failed: 0, neverRun: 0 });
  expect(overview.checks.outcomes.blocked).toHaveLength(6);
  expect(buildOverview(records, outcomes, []).checks.total).toBe(17);
  expect(buildOverview(records, outcomes, [], undefined, releaseScope({})!).checks.total).toBe(0);
});

it('counts only capabilities linked to the active release', () => {
  const nodes = [
    { id: 'current', status: 'implemented', declaredBy: 'M-current' },
    { id: 'future', status: 'not_implemented', horizon: 'later', declaredBy: 'M-future' }
  ];
  const tasks = [record('T-done', 'task', 'done', { affects: ['M-current'] })];
  const scope = releaseScope({ tasks: ['T-done'] })!;
  expect(overviewCapabilities(nodes, scope, tasks)).toMatchObject({ percent: 100, total: 1 });
  expect(overviewCapabilities(nodes, releaseScope({ capabilities: ['future'] })!)).toMatchObject({ percent: 0, total: 1 });
});

it('keeps an open requirement in the denominator after excluding retired requirements', () => {
  const records = [
    record('R-done', 'requirement', 'approved', { verified_by: ['V-ok'] }),
    record('R-open', 'requirement', 'approved'),
    record('R-legacy', 'requirement', 'legacy'),
    record('R-deferred', 'requirement', 'deferred'),
    record('T-done', 'task', 'done', { implements: ['R-done'] }),
    record('V-ok', 'verification', 'approved')
  ];
  const scope = releaseScope({ tasks: ['T-done'], requirements: ['R-open', 'R-legacy', 'R-deferred'] })!;
  const results = { 'V-ok': { state: 'passed', at: '2026-12-03', runner: 'fixture' } } as const;
  expect(buildOverview(records, results, [], undefined, scope).requirements).toMatchObject({ done: 1, total: 2, percent: 50 });
});
