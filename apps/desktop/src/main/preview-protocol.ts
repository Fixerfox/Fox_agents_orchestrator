import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isViewerUrl, previewCspFor } from './window';

/** Archivos de la página del visor 3D; nada más se sirve con ese nombre [R100.3]. */
export const VIEWER_FILES = ['model.html', 'model.js', 'model.css'] as const;

/** Archivo del visor que pide `orq-preview://viewer/<archivo>`, dentro de `dir` (los archivos de la app) [R100.3]. */
export function viewerFile(url: string, dir: string): string | undefined {
  if (!isViewerUrl(url)) return undefined;
  const name = url.slice('orq-preview://viewer/'.length).split(/[?#]/)[0]!;
  return (VIEWER_FILES as readonly string[]).includes(name) ? path.join(dir, name) : undefined;
}

/**
 * Lo que lee el visor (modelos y lo que nombran) lleva `Access-Control-Allow-Origin: *`: el visor va en un marco
 * aislado de origen `null`. Las webs previsualizadas no pueden leerlo igualmente: su CSP no deja conectar [R100.3].
 */
const CORS_RE = /\.(?:glb|gltf|obj|mtl|stl|bin|png|jpe?g|webp|gif|ktx2)$/i;

/**
 * Respuesta del protocolo `orq-preview` con la CSP en la propia respuesta: no depende de que `onHeadersReceived` se
 * aplique a `protocol.handle` [R89.9]. El visor 3D lleva la suya [R100.3].
 */
export async function previewResponse(abs: string | undefined, fetchFile: (url: string) => Promise<Response>, url = ''): Promise<Response> {
  const secure = (h: Headers) => {
    h.set('Content-Security-Policy', previewCspFor(url));
    h.set('X-Content-Type-Options', 'nosniff');
    if (abs && CORS_RE.test(abs)) h.set('Access-Control-Allow-Origin', '*');
    return h;
  };
  if (!abs) return new Response('No encontrado', { status: 404, headers: secure(new Headers({ 'Content-Type': 'text/plain; charset=utf-8' })) });
  const r = await fetchFile(pathToFileURL(abs).toString());
  return new Response(r.body, { status: r.status, headers: secure(new Headers(r.headers)) });
}

/** Lo que «Abrir fuera» abre con el programa del sistema; lo demás se enseña en su carpeta [R89.10]. */
export const OPEN_OUTSIDE_EXTENSIONS = ['html', 'htm', 'pdf', 'md', 'txt', 'csv', 'json', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp'] as const;

/** «Abrir fuera» de una vista previa: documentos e imágenes con su programa; nada ejecutable [R89.10]. */
export async function openOutside(abs: string, shell: { openPath(p: string): Promise<string>; showItemInFolder(p: string): void }): Promise<void> {
  const ext = path.extname(abs).slice(1).toLowerCase();
  if (!(OPEN_OUTSIDE_EXTENSIONS as readonly string[]).includes(ext)) {
    shell.showItemInFolder(abs);
    return;
  }
  const err = await shell.openPath(abs);
  if (err) throw new Error(err);
}
