import type { FilePreview } from '@orquestador/editor';

export type ModelFormat = NonNullable<FilePreview['format']>;

/** Formatos que sabe abrir el visor [R100.1]. */
export const VIEWER_FORMATS: readonly ModelFormat[] = ['glb', 'gltf', 'obj', 'stl'];
/** Dirección de la página del visor, servida por el proceso principal [R100.3]. */
export const VIEWER_PAGE = 'orq-preview://viewer/model.html';

export interface ViewerParams {
  src: string;
  format: ModelFormat;
  /** Miniatura: una sola imagen, sin controles, y se libera WebGL [R100.4]. */
  thumb: boolean;
}

/** Solo se aceptan modelos del protocolo de vistas previas: la copia de un paso o la carpeta en marcha [R100.3]. */
const SRC_RE = /^orq-preview:\/\/(?:run|live)\/[^?#]+$/;

/** Lee `#src=…&format=…&thumb=1`; `undefined` si algo no es válido, y entonces el visor no carga nada [R100.3]. */
export function parseViewerHash(hash: string): ViewerParams | undefined {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const src = q.get('src') ?? '';
  const format = (q.get('format') ?? '') as ModelFormat;
  if (!SRC_RE.test(src) || src.includes('..') || !VIEWER_FORMATS.includes(format)) return undefined;
  return { src, format, thumb: q.get('thumb') === '1' };
}

/** Dirección del visor para un modelo [R100.3][R100.4]. */
export function viewerUrl(src: string, format: ModelFormat, thumb = false): string {
  const q = new URLSearchParams({ src, format });
  if (thumb) q.set('thumb', '1');
  return `${VIEWER_PAGE}#${q.toString()}`;
}

/** Tamaño legible del modelo para el pie del visor [R100.3]. */
export function formatSize(x: number, y: number, z: number): string {
  const r = (n: number) => (Math.abs(n) >= 100 ? Math.round(n).toString() : n >= 10 ? n.toFixed(1) : n.toFixed(2));
  return `${r(x)} × ${r(y)} × ${r(z)}`;
}
