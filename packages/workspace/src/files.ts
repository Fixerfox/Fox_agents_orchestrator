import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { generatedFolders } from '@orquestador/core';

export type Manifest = Map<string, { hash: string; size: number }>;

/** Nombres que nunca se copian ni se comparan. */
export const DEFAULT_IGNORE = ['.git', '.orquestador', 'node_modules'];

const posix = (p: string) => p.split(sep).join('/');

export function isIgnored(rel: string, ignore: readonly string[]): boolean {
  const parts = rel.split('/');
  return ignore.some((pattern) => {
    const pat = pattern.replace(/\/+$/, '');
    return pat.includes('/') ? rel === pat || rel.startsWith(pat + '/') : parts.includes(pat);
  });
}

/**
 * Archivos de una carpeta con su hash, sin las carpetas generadas del motor de juego [R107.2]. Con `onUnreadable`, un
 * archivo bloqueado se salta y se dice cuál; sin él, falla: quien compara no puede tomarlo por borrado [R107.3].
 */
export async function manifestOf(root: string, ignore: readonly string[] = DEFAULT_IGNORE, onUnreadable?: (rel: string) => void): Promise<Manifest> {
  const out: Manifest = new Map();
  async function walk(dir: string, prefix: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const generated = new Set(generatedFolders(entries.map((e) => e.name)));
    for (const e of entries) {
      if (e.isDirectory() && generated.has(e.name)) continue;
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (isIgnored(rel, ignore)) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) await walk(full, rel);
      else if (e.isFile()) {
        let buf: Buffer;
        try {
          buf = await fs.readFile(full);
        } catch (err) {
          if (!onUnreadable) throw err;
          onUnreadable(rel);
          continue;
        }
        out.set(rel, { hash: createHash('sha1').update(buf).digest('hex'), size: buf.length });
      }
    }
  }
  await walk(root, '');
  return out;
}

export function totalSize(m: Manifest): number {
  let n = 0;
  for (const f of m.values()) n += f.size;
  return n;
}

/** Resuelve `rel` dentro de `root`; lanza si intenta salir (../, rutas absolutas). */
export function resolveInside(root: string, rel: string): string {
  const base = resolve(root);
  const full = resolve(base, rel);
  if (rel === '' || full === base || !full.startsWith(base + sep) || /^[A-Za-z]:|^[\\/]/.test(rel)) {
    throw new Error(`Ruta fuera del espacio permitido: ${rel}`);
  }
  return full;
}

export async function copyFileTo(from: string, to: string): Promise<void> {
  await fs.mkdir(dirname(to), { recursive: true });
  await fs.copyFile(from, to);
}

export async function copyFiles(srcRoot: string, dstRoot: string, rels: Iterable<string>, onUnreadable?: (rel: string) => void): Promise<void> {
  for (const rel of rels) {
    try {
      await copyFileTo(join(srcRoot, ...rel.split('/')), join(dstRoot, ...rel.split('/')));
    } catch (err) {
      if (!onUnreadable) throw err;
      onUnreadable(rel);
    }
  }
}

export async function readIfExists(path: string): Promise<Buffer | undefined> {
  try {
    return await fs.readFile(path);
  } catch {
    return undefined;
  }
}

export { posix };
