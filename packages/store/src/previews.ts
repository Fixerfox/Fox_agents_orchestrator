import { promises as fs } from 'node:fs';
import path from 'node:path';
import { encodeStepKey, safePreviewPath } from '@orquestador/core';

export { encodeStepKey, safePreviewPath };

/** Tope de lo que se copia por paso para la vista previa [R54.3]. */
export const PREVIEW_STEP_MAX_BYTES = 20 * 1024 * 1024;
/** Carpeta de las copias dentro de la de cada ejecución [R54.3]. */
export const PREVIEWS_DIR = 'previews';

/** Carpeta con la copia de lo que hizo un paso en una ejecución [R54.3]. */
export const previewDir = (runDir: string, key: string): string => path.join(runDir, PREVIEWS_DIR, encodeStepKey(key));

const HTML_RE = /\.html?$/i;
const CSS_RE = /\.css$/i;
const REF_RE = /(?:\b(?:src|href|poster)\s*=\s*["']([^"']+)["'])|(?:url\(\s*["']?([^"')]+)["']?\s*\))/gi;

/** Recursos relativos que enlaza una web o una hoja de estilos (CSS, JS, imágenes…), resueltos desde su carpeta [R54.3]. */
export function relativeAssets(text: string, rel: string): string[] {
  const dir = path.posix.dirname(rel);
  const out = new Set<string>();
  for (const m of text.matchAll(REF_RE)) {
    const raw = (m[1] ?? m[2] ?? '').trim().split(/[?#]/)[0]!;
    if (!raw || raw.startsWith('/') || raw.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(raw)) continue;
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      /* se usa tal cual */
    }
    const joined = path.posix.normalize(dir === '.' ? decoded : `${dir}/${decoded}`);
    if (safePreviewPath(joined)) out.add(joined);
  }
  return [...out];
}

const GLTF_RE = /\.gltf$/i;
const OBJ_RE = /\.obj$/i;
const MTL_RE = /\.mtl$/i;

/** Une una ruta relativa al archivo que la nombra; descarta las absolutas, externas, `data:` o que salgan de la carpeta. */
function resolveRef(raw: string, rel: string): string | undefined {
  const ref = raw.trim();
  if (!ref || ref.startsWith('/') || ref.startsWith('\\') || /^[a-z][a-z0-9+.-]*:/i.test(ref)) return undefined;
  let decoded = ref;
  try {
    decoded = decodeURIComponent(ref);
  } catch {
    /* se usa tal cual */
  }
  decoded = decoded.replace(/\\/g, '/');
  const dir = path.posix.dirname(rel);
  const joined = path.posix.normalize(dir === '.' ? decoded : `${dir}/${decoded}`);
  return safePreviewPath(joined) ? joined : undefined;
}

/**
 * Recursos que enlaza un modelo 3D: los `buffers` e `images` de un `.gltf`, el `mtllib` de un `.obj` y las
 * texturas `map_*` de un `.mtl`, resueltos desde su carpeta [R100.2].
 */
export function modelAssets(text: string, rel: string): string[] {
  const refs: string[] = [];
  if (GLTF_RE.test(rel)) {
    try {
      const doc = JSON.parse(text) as { buffers?: { uri?: unknown }[]; images?: { uri?: unknown }[] };
      for (const x of [...(Array.isArray(doc.buffers) ? doc.buffers : []), ...(Array.isArray(doc.images) ? doc.images : [])]) {
        if (x && typeof x.uri === 'string') refs.push(x.uri);
      }
    } catch {
      return [];
    }
  } else if (OBJ_RE.test(rel)) {
    for (const m of text.matchAll(/^[ \t]*mtllib[ \t]+(.+?)[ \t]*$/gm)) refs.push(m[1]!);
  } else if (MTL_RE.test(rel)) {
    // La última palabra es la textura: antes pueden ir opciones (`-s 1 1 1`).
    for (const m of text.matchAll(/^[ \t]*(?:map_\w+|bump|disp|decal|norm)[ \t]+(.+?)[ \t]*$/gim)) refs.push(m[1]!.split(/[ \t]+/).pop()!);
  }
  const out = new Set<string>();
  for (const r of refs) {
    const joined = resolveRef(r, rel);
    if (joined) out.add(joined);
  }
  return [...out];
}

/** ¿`abs` (ya resuelto) queda dentro de `root`? */
async function inside(root: string, abs: string): Promise<string | undefined> {
  try {
    const real = await fs.realpath(abs);
    const rel = path.relative(await fs.realpath(root), real);
    return rel.startsWith('..') || path.isAbsolute(rel) ? undefined : real;
  } catch {
    return undefined;
  }
}

/**
 * Copia lo que hizo un paso (y lo que enlazan sus webs, hojas de estilos y modelos 3D) a la carpeta de vista previa de la
 * ejecución, hasta `maxBytes`. Lo que no existe, es secreto o no cabe se salta [R54.3].
 */
export async function snapshotStep(opts: {
  runDir: string;
  workRoot: string;
  key: string;
  files: readonly string[];
  blocked?: (rel: string) => boolean;
  maxBytes?: number;
}): Promise<{ copied: string[]; skipped: string[] }> {
  const max = opts.maxBytes ?? PREVIEW_STEP_MAX_BYTES;
  const dest = previewDir(opts.runDir, opts.key);
  const queue = opts.files.map((f) => f.replace(/\\/g, '/'));
  const seen = new Set<string>();
  const copied: string[] = [];
  const skipped: string[] = [];
  let total = 0;
  while (queue.length > 0) {
    const rel = queue.shift()!;
    if (seen.has(rel)) continue;
    seen.add(rel);
    if (!safePreviewPath(rel) || opts.blocked?.(rel)) {
      skipped.push(rel);
      continue;
    }
    const real = await inside(opts.workRoot, path.join(opts.workRoot, ...rel.split('/')));
    const stat = real ? await fs.stat(real).catch(() => undefined) : undefined;
    if (!real || !stat?.isFile() || total + stat.size > max) {
      skipped.push(rel);
      continue;
    }
    const target = path.join(dest, ...rel.split('/'));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(real, target);
    total += stat.size;
    copied.push(rel);
    if (HTML_RE.test(rel) || CSS_RE.test(rel)) {
      const text = await fs.readFile(real, 'utf8').catch(() => '');
      for (const a of relativeAssets(text, rel)) if (!seen.has(a)) queue.push(a);
    } else if (GLTF_RE.test(rel) || OBJ_RE.test(rel) || MTL_RE.test(rel)) {
      const text = await fs.readFile(real, 'utf8').catch(() => '');
      for (const a of modelAssets(text, rel)) if (!seen.has(a)) queue.push(a);
    }
  }
  return { copied, skipped };
}

/** Ruta absoluta de la copia de un archivo de un paso, si existe y no se sale de su carpeta [R54.4]. */
export async function findPreview(runDir: string, key: string, rel: string): Promise<string | undefined> {
  if (!safePreviewPath(rel)) return undefined;
  const dir = previewDir(runDir, key);
  const real = await inside(dir, path.join(dir, ...rel.split('/')));
  if (!real) return undefined;
  const stat = await fs.stat(real).catch(() => undefined);
  return stat?.isFile() ? real : undefined;
}

/** Una de las dos versiones guardadas de un conflicto al juntar ramas [R73.16]. */
export async function findConflict(runDir: string, rel: string): Promise<string | undefined> {
  if (!safePreviewPath(rel)) return undefined;
  const dir = path.join(runDir, 'conflicts');
  const real = await inside(dir, path.join(dir, ...rel.split('/')));
  if (!real) return undefined;
  const stat = await fs.stat(real).catch(() => undefined);
  return stat?.isFile() ? real : undefined;
}
