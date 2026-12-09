import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { resolveInside } from '../../paths';
import type { MapV2Graph, MapV2Kind } from '../domain/graph';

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
}

/** Storage for already validated and authorized revisions. */
export function mapV2Files(root: string) {
  function path(id: string) {
    if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) throw new Error('Недопустимый ID карты');
    return resolveInside(root, `docs/development/maps-v2/${id}.json`);
  }

  function read(id: string): MapV2Revision | null {
    const file = path(id);
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as MapV2Revision;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  function save(draft: Omit<MapV2Revision, 'revision'>, expected: number | null): MapV2Revision | null {
    const file = path(draft.id);
    const current = read(draft.id);
    if ((current?.revision ?? null) !== expected) return null;
    const saved = { ...draft, revision: (current?.revision ?? 0) + 1 };
    mkdirSync(dirname(file), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    writeFileSync(temporary, JSON.stringify(saved, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    try {
      renameSync(temporary, file);
    } catch (error) {
      unlinkSync(temporary);
      throw error;
    }
    return saved;
  }

  return { read, save };
}
