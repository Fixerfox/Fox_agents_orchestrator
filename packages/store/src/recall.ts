import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { safeRecollection, type RecallIndex, type Recollection } from '@orquestador/core';
import { StoreError } from './errors';
import type { ProjectPaths } from './paths';
import { memoryDir } from './project-memory';
import { readVersioned, writeVersioned } from './versioned-json';

const spec = { kind: 'recuerdos del proyecto', current: 1 };
type Change = { add: Recollection[] } | { enabled: boolean } | { forget: string } | { clear: true };
const writes = new Map<string, Promise<unknown>>();

async function read(file: string): Promise<RecallIndex> {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > 4000000) throw new StoreError('invalid', 'Índice de recuerdos no válido.');
    const { data } = await readVersioned<RecallIndex>(file, spec);
    if (typeof data.enabled !== 'boolean' || !Array.isArray(data.items) || data.items.length > 300 ||
      !data.items.every(r => safeRecollection(r) && typeof r.id === 'string' && typeof r.at === 'string')) {
      throw new StoreError('corrupt', 'Índice de recuerdos no válido.');
    }
    return { enabled: data.enabled, items: data.items };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { enabled: true, items: [] };
    throw error;
  }
}

export async function projectRecall(paths: ProjectPaths, change?: Change): Promise<RecallIndex> {
  const file = path.join(await memoryDir(paths), 'recall.json');
  const pending = writes.get(file) ?? Promise.resolve();
  const next = pending.catch(() => undefined).then(async () => {
    const index = await read(file);
    if (!change) return index;
    if ('enabled' in change) index.enabled = change.enabled;
    else if ('forget' in change) index.items = index.items.filter(i => i.id !== change.forget);
    else if ('clear' in change) index.items = [];
    else {
      if (!index.enabled || !change.add.length) return index;
      for (const r of change.add.filter(safeRecollection)) {
        const same = (i: Recollection) => r.agentId === i.agentId && r.kind === i.kind &&
          (r.file ? r.file === i.file : r.text === i.text);
        index.items = index.items.filter(i => !same(i));
        index.items.unshift({ ...r, id: randomUUID(), at: new Date().toISOString() });
      }
      index.items.length = Math.min(300, index.items.length);
    }
    await writeVersioned(file, { schemaVersion: 1, ...index }, spec);
    return index;
  });
  writes.set(file, next);
  try { return await next; }
  finally { if (writes.get(file) === next) writes.delete(file); }
}
