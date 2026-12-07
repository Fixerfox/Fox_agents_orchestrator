import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { MediaStore } from '@orquestador/core';
import type { ProjectStore } from './project';

/** Carpeta de las imágenes de las herramientas dentro de la de cada ejecución [R100.6]. */
export const MEDIA_DIR = 'media';

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MIME: Record<string, string> = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));
const ID_RE = /^[a-z0-9]{6,40}$/;

/** Escribe la imagen en `<ejecución>/media/<id>.<ext>` y devuelve su id [R100.6]. */
export async function saveMedia(runDir: string, bytes: Uint8Array, mime: string): Promise<string> {
  const ext = EXT[mime];
  if (!ext) throw new Error(`Tipo de imagen no admitido: ${mime}`);
  const dir = path.join(runDir, MEDIA_DIR);
  await fs.mkdir(dir, { recursive: true });
  // Orden de llegada en el nombre (para listarlas) y azar para que dos a la vez no choquen.
  const id = `${Date.now().toString(36)}${randomBytes(4).toString('hex')}`;
  await fs.writeFile(path.join(dir, `${id}.${ext}`), bytes, { flag: 'wx' });
  return id;
}

/** La imagen `mediaId` de una ejecución; nada si el id no es válido o no existe [R100.7]. */
export async function findMedia(runDir: string, mediaId: string): Promise<{ path: string; mime: string } | undefined> {
  if (!ID_RE.test(mediaId)) return undefined;
  for (const [ext, mime] of Object.entries(MIME)) {
    const file = path.join(runDir, MEDIA_DIR, `${mediaId}.${ext}`);
    const stat = await fs.stat(file).catch(() => undefined);
    if (stat?.isFile()) return { path: file, mime };
  }
  return undefined;
}

/** El proyecto como `MediaStore` [R100.6]. */
export function mediaStoreOf(store: Pick<ProjectStore, 'paths'>): MediaStore {
  return { save: (runId, bytes, mime) => saveMedia(store.paths.runDir(runId), bytes, mime) };
}
