import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { normalMemoryText, safeRecollection, type RecallIndex, type Recollection } from '@orquestador/core';
import { StoreError } from './errors';
import { resolveInside, type ProjectPaths } from './paths';
import { memoryDir } from './project-memory';
import { readVersioned, writeVersioned } from './versioned-json';

const spec = { kind: 'recuerdos del proyecto', current: 1 };
type Change = { add: Recollection[] } | { enabled: boolean } | { forget: string } | { clear: true };
const writes = new Map<string, Promise<unknown>>();

type Entry = RecallIndex['items'][number] & { stamps?: string[] };

async function fingerprint(root: string, file: string): Promise<string> {
  try {
    const parts = file.split(/[\\/]/);
    if (parts.some(p => !p || p === '.' || p === '..' || p === '.orquestador' || p.includes(':'))) return '';
    const target = resolveInside(root, file);
    let at = root;
    for (const part of parts) {
      at = path.join(at, part);
      if ((await fs.lstat(at)).isSymbolicLink()) return '';
    }
    const stat = await fs.lstat(target);
    if (!stat.isFile() || stat.nlink !== 1) return '';
    if (stat.size > 524288) return [stat.size, stat.mtimeMs, stat.ctimeMs].join('/');
    const handle = await fs.open(target, 'r');
    try {
      const current = await handle.stat();
      if (current.ino !== stat.ino || current.dev !== stat.dev || current.size !== stat.size) return '';
      const bytes = Buffer.alloc(stat.size);
      if ((await handle.read(bytes)).bytesRead !== stat.size) return '';
      return createHash('sha256').update(bytes).digest('hex');
    } finally { await handle.close(); }
  } catch { return ''; }
}

function fileChecks(root: string) {
  const cache = new Map<string, Promise<string>>();
  return async (entry: Entry) => {
    const files = entry.file ? [entry.file] : entry.dependencies ?? [];
    return Promise.all(files.map(file => {
      if (!cache.has(file)) cache.set(file, fingerprint(root, file));
      return cache.get(file)!;
    }));
  };
}

function subject(r: Recollection) {
  if (r.kind === 'resource' && r.file) return r.file;
  if (r.kind !== 'preference' && r.kind !== 'decision') return;
  const text = r.text.trim().replace(/^(?:prefiero|preferimos|decisi[oó]n)\s+/i, '');
  if (/https?:\/\//i.test(text)) return;
  const explicit = /^([^:=]{2,100})\s*[:=]\s*\S/.exec(text);
  if (explicit) return normalMemoryText(explicit[1]!);
  if (r.kind !== 'preference') return;
  const scoped = /^(?:el|la)\s+([\p{L}]+)\s+(?:#[\da-f]+|[\w-]+|"[^"]+") para (.+) de este proyecto[.!]?$/iu.exec(text);
  if (scoped) return normalMemoryText(scoped[1]! + ' para ' + scoped[2]!);
  const attribute = /^(?:el|la)\s+([\p{L}]+(?: de [\p{L}]+)*)\s+(?:#[\da-f]+|[\w-]+|"[^"]+")(?: para este proyecto)?[.!]?$/iu.exec(text);
  return attribute && !/^(?:de|para|con|sin)\b/i.test(attribute[1]!) ? normalMemoryText(attribute[1]!) : undefined;
}

// Orden del índice, no del reloj. Migración aditiva de índices v1.
function register(active: Map<string, Entry>, item: Entry, adding = false) {
  const key = subject(item);
  if (!key || item.supersededBy) return true;
  const scope = JSON.stringify([item.kind, item.agentId, key]);
  const old = active.get(scope);
  if (adding && old?.text === item.text && JSON.stringify(old.stamps) === JSON.stringify(item.stamps) &&
      old.inventoryComplete === item.inventoryComplete && JSON.stringify(old.facts) === JSON.stringify(item.facts) && JSON.stringify(old.dependencies) === JSON.stringify(item.dependencies)) return false;
  if (old) {
    old.supersededBy = item.id;
    old.replacementReason = item.file ? 'Nueva entrega de la misma ruta' : 'Nueva declaración del mismo atributo';
  }
  item.version ??= (old?.version ?? 0) + 1;
  active.set(scope, item);
  return true;
}

async function read(file: string, active: Map<string, Entry>): Promise<RecallIndex> {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > 4000000) throw new StoreError('invalid', 'Índice de recuerdos no válido.');
    const { data } = await readVersioned<RecallIndex>(file, spec);
    if (typeof data.enabled !== 'boolean' || !Array.isArray(data.items) || data.items.length > 300 ||
      !data.items.every(r => safeRecollection(r) && typeof r.id === 'string' && typeof r.at === 'string' &&
        (r.version === undefined || (Number.isSafeInteger(r.version) && r.version > 0)) &&
        (r.supersededBy === undefined || (typeof r.supersededBy === 'string' && !!r.supersededBy &&
          typeof r.replacementReason === 'string' && r.replacementReason.length <= 120)))) {
      throw new StoreError('corrupt', 'Índice de recuerdos no válido.');
    }
    for (const item of [...data.items].reverse()) register(active, item);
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
    const active = new Map<string, Entry>();
    const index = await read(file, active);
    const check = fileChecks(paths.root);
    if (!change) {
      if (index.enabled) for (const entry of index.items as Entry[]) {
        if (entry.supersededBy) continue;
        if (!entry.stamps) {
          if (entry.facts?.evidence?.length) entry.stale = true;
          continue;
        }
        const now = await check(entry);
        if (now.includes('') || JSON.stringify(now) !== JSON.stringify(entry.stamps)) entry.stale = true;
      }
      return index;
    }
    if ('enabled' in change) index.enabled = change.enabled;
    else if ('forget' in change) index.items = index.items.filter(i => i.id !== change.forget);
    else if ('clear' in change) index.items = [];
    else {
      if (!index.enabled || !change.add.length) return index;
      for (const r of change.add.filter(safeRecollection)) {
        const { kind, text, file: resource, source, taskId, agentId } = r;
        if (kind === 'procedure' && r.invalidates) {
          index.items = index.items.filter(i => i.kind !== kind || i.agentId !== agentId || i.control !== r.control);
          continue;
        }
        const entry: Entry = { kind, text, source, file: resource, taskId, agentId, facts: r.facts, dependencies: r.dependencies, ...(r.inventoryComplete ? { inventoryComplete: true } : {}),
          id: randomUUID(), at: new Date().toISOString() };
        const stamps = await check(entry);
        if (stamps.length) entry.stamps = stamps;
        if (kind === 'procedure') {
          if (!stamps.length || stamps.includes('') || !r.control) continue;
          const previous = index.items.find(i => i.kind === kind && i.agentId === agentId && i.control === r.control &&
            JSON.stringify(i.dependencies) === JSON.stringify(r.dependencies) && JSON.stringify((i as Entry).stamps) === JSON.stringify(stamps));
          entry.control = r.control;
          entry.origins = [...new Set([...(previous?.origins ?? []),source])].slice(-20);
          index.items = index.items.filter(i => i.kind !== kind || i.agentId !== agentId || i.control !== r.control ||
            JSON.stringify(i.dependencies) !== JSON.stringify(r.dependencies));
        }
        if (!register(active, entry, true)) continue;
        if (!entry.version) index.items = index.items.filter(i =>
          i.agentId !== agentId || i.kind !== kind || i.text !== text || i.file !== resource);
        index.items.unshift(entry);
      }
      let excess = index.items.length - 300;
      if (excess > 0) index.items = index.items.reverse().filter(item => {
        if (excess <= 0 || !item.supersededBy) return true;
        excess--;
        return false;
      }).reverse().slice(0, 300);
    }
    // El índice siempre debe caber en el límite de lectura, incluso con notas multibyte.
    let bytes = 128;
    const over = index.items.findIndex(item => (bytes += Buffer.byteLength(JSON.stringify(item, null, 2)) + 1024) > 3700000);
    if (over >= 0) index.items.length = over;
    await writeVersioned(file, { schemaVersion: 1, ...index }, spec);
    return index;
  });
  writes.set(file, next);
  try { return await next; }
  finally { if (writes.get(file) === next) writes.delete(file); }
}
