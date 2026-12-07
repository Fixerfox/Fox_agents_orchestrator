import type { RunEvent } from '@orquestador/core';

/** Imagen de una herramienta en la transcripción; sin `mediaId` si no se guardó [R100.8]. */
export interface ToolMediaView {
  mime: string;
  size: number;
  mediaId?: string;
  skipped?: string;
}

/** Lo que enseña la Galería: un archivo (imagen o modelo 3D) de la copia de un paso, o una imagen de una herramienta [R100.9]. */
export type GalleryItem =
  | { kind: 'file'; key: string; path: string; type: 'image' | 'model' }
  | { kind: 'media'; key: string; tool: string; mediaId: string; mime: string; size: number };

const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;
const MODEL_RE = /\.(glb|gltf|obj|stl)$/i;

/**
 * Imágenes y modelos de una ejecución (o de un paso, con `stepKey`), en orden de llegada: los archivos que hizo cada
 * paso (una vez cada uno) y las imágenes guardadas que devolvieron sus herramientas [R100.9].
 */
export function galleryItems(events: readonly RunEvent[], stepKey?: string): GalleryItem[] {
  const out: GalleryItem[] = [];
  const seen = new Set<string>();
  for (const e of events) {
    if (e.type !== 'file.produced' && e.type !== 'tool.media') continue;
    const key = [...(e.nodePath ?? []), e.nodeId].join('/');
    if (stepKey !== undefined && key !== stepKey) continue;
    if (e.type === 'tool.media') {
      if (e.mediaId) out.push({ kind: 'media', key, tool: e.tool, mediaId: e.mediaId, mime: e.mime, size: e.size });
      continue;
    }
    const type: 'image' | 'model' | undefined = IMAGE_RE.test(e.path) ? 'image' : MODEL_RE.test(e.path) ? 'model' : undefined;
    const id = `${key}\u0000${e.path}`;
    if (!type || seen.has(id)) continue;
    seen.add(id);
    out.push({ kind: 'file', key, path: e.path, type });
  }
  return out;
}
