import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { resolveInside } from '../../paths';
import type { MapV2Graph, MapV2Kind } from '../domain/graph';
import type { MapV2Proposal } from '../application/proposals';
import type { MapV2TemplateDefinition } from '../domain/template-definition';

export interface MapV2Revision {
  id: string;
  title: string;
  kind: MapV2Kind;
  templateId: string;
  templateVersion: string;
  childLimit: number;
  revision: number;
  actor: string;
  updatedAt: string;
  graph: MapV2Graph;
  deletedAt?: string;
  template?: MapV2TemplateDefinition;
  layout?: Record<string, Record<string, { x: number; y: number }>>;
}

export interface MapV2Grant {
  login: string;
  create: boolean;
  maps: Record<string, ('read' | 'edit' | 'delete')[]>;
}

/** Storage for already validated and authorized revisions. */
export function mapV2Files(root: string) {
  function path(id: string, directory = 'maps-v2') {
    if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) throw new Error('Недопустимый ID карты');
    return resolveInside(root, `docs/development/${directory}/${id}.json`);
  }

  function readJson<T>(file: string): T | null {
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  function writeJson(file: string, value: unknown) {
    mkdirSync(dirname(file), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    try {
      renameSync(temporary, file);
    } catch (error) {
      unlinkSync(temporary);
      throw error;
    }
  }

  const read = (id: string) => readJson<MapV2Revision>(path(id));
  const history = (id: string, revision: number) => path(id, 'maps-v2/history/' + revision);
  const atRevision = (id: string, revision?: number) => {
    const current = read(id);
    if (!current || current.deletedAt) return null;
    if (revision === undefined || revision === current.revision) return current;
    if (!Number.isSafeInteger(revision) || revision < 1 || revision > current.revision) return null;
    return readJson<MapV2Revision>(history(id, revision));
  };
  const proposalPath = (id: string) => path(id, 'maps-v2/proposals');
  const readProposal = (id: string) => readJson<MapV2Proposal>(proposalPath(id));
  const saveProposal = (proposal: MapV2Proposal) => writeJson(proposalPath(proposal.id), proposal);

  function listIds(directory: string) {
    try {
      return readdirSync(resolveInside(root, `docs/development/${directory}`))
        .filter(name => /^[a-z0-9][a-z0-9-]{0,79}\.json$/.test(name))
        .map(name => name.slice(0, -5));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }

  function save(draft: Omit<MapV2Revision, 'revision'>, expected: number | null): MapV2Revision | null {
    const current = read(draft.id);
    if ((current?.revision ?? null) !== expected) return null;
    const saved = { ...draft, revision: (current?.revision ?? 0) + 1 };
    if (current) writeJson(history(current.id, current.revision), current);
    writeJson(path(draft.id), saved);
    return saved;
  }

  const published = path('published', 'maps-v2/links');
  const links = () => readJson<import('../application/destinations').ViewLink[]>(published) ?? [];
  return {
    links, publishLink: (link: import('../application/destinations').ViewLink) => {
      const current = links();
      if (!current.some(item => JSON.stringify(item) === JSON.stringify(link))) writeJson(published, [...current, link]);
    },
    atRevision, read, save, readProposal, saveProposal,
    grants: () => readJson<MapV2Grant[]>(path('grants', 'maps-v2/access')) ?? [],
    saveGrants: (grants: MapV2Grant[]) => writeJson(path('grants', 'maps-v2/access'), grants),
    list: () => listIds('maps-v2').flatMap(id => read(id) ?? []),
    listProposals: () => listIds('maps-v2/proposals').flatMap(id => readProposal(id) ?? [])
  };
}
