import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { previewResponse, viewerFile, VIEWER_FILES } from '../src/main/preview-protocol';
import { PREVIEW_CSP, VIEWER_CSP, isViewerUrl, previewCspFor } from '../src/main/window';

const ok = (type: string) => async () => new Response('x', { status: 200, headers: { 'Content-Type': type } });

describe('SPEC-100 · página del visor 3D en el proceso principal', () => {
  it('[R100.3] el visor solo sirve sus tres archivos, de la carpeta de la app', () => {
    const dir = join('C:', 'app', 'viewer');
    for (const f of VIEWER_FILES) expect(viewerFile(`orq-preview://viewer/${f}#src=x`, dir)).toBe(join(dir, f));
    for (const bad of ['orq-preview://viewer/../main.cjs', 'orq-preview://viewer/otro.js', 'orq-preview://viewer/', 'orq-preview://run/r1/a/model.html']) {
      expect(viewerFile(bad, dir)).toBeUndefined();
    }
    expect(isViewerUrl('orq-preview://viewer/model.html')).toBe(true);
    expect(isViewerUrl('orq-preview://run/r1/viewer/model.html')).toBe(false);
  });

  it('[R100.3] la CSP del visor: scripts y estilos solo suyos; lee del protocolo, sin red', async () => {
    expect(VIEWER_CSP).toContain("default-src 'none'");
    expect(VIEWER_CSP).toContain('script-src orq-preview://viewer;');
    expect(VIEWER_CSP).not.toMatch(/'unsafe-(inline|eval)'/);
    expect(VIEWER_CSP).toMatch(/connect-src orq-preview: data: blob:/);
    expect(VIEWER_CSP).not.toMatch(/https?:|\*/);
    expect(previewCspFor('orq-preview://viewer/model.html')).toBe(VIEWER_CSP);
    expect(previewCspFor('orq-preview://run/r1/a/index.html')).toBe(PREVIEW_CSP);
    const page = await previewResponse(join('C:', 'app', 'viewer', 'model.html'), ok('text/html'), 'orq-preview://viewer/model.html');
    expect(page.headers.get('Content-Security-Policy')).toBe(VIEWER_CSP);
    expect(page.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('[R100.3] los modelos y lo que nombran llevan CORS abierto; las webs no', async () => {
    for (const f of ['cofre.glb', 'casa.gltf', 'casa.bin', 'roca.obj', 'roca.mtl', 'pieza.stl', 'muro.png']) {
      const r = await previewResponse(join('C:', 'x', f), ok('application/octet-stream'), `orq-preview://run/r1/a/${f}`);
      expect(r.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(r.headers.get('Content-Security-Policy')).toBe(PREVIEW_CSP);
    }
    for (const f of ['index.html', 'app.js', 'datos.json']) {
      const r = await previewResponse(join('C:', 'x', f), ok('text/plain'), `orq-preview://run/r1/a/${f}`);
      expect(r.headers.get('Access-Control-Allow-Origin')).toBeNull();
    }
    // Las webs previsualizadas siguen sin poder conectar, así que no leen esos archivos.
    expect(PREVIEW_CSP).toContain("connect-src 'none'");
  });

  it('[R100.3] la página del visor carga solo sus archivos, sin scripts en línea', () => {
    const html = readFileSync(join(__dirname, '..', '..', '..', 'packages', 'ui', 'src', 'common', 'viewer', 'model.html'), 'utf8');
    expect(html).toContain('<script src="model.js"></script>');
    expect(html).not.toMatch(/<script>(?!<\/script>)/);
    expect(html).not.toMatch(/\son\w+=/);
    expect(html).not.toMatch(/https?:/);
  });
});
