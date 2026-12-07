// @vitest-environment jsdom
import './setup';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import type { FilePreview } from '@orquestador/editor';
import { fileKind } from '../src/diagrams';
import { PreviewBody } from '../src/runs/Preview';
import { formatSize, parseViewerHash, viewerUrl } from '../src/common/viewer/params';
import { baseOf, loadModel, mtllibsOf, sceneStats } from '../src/common/viewer/scene';

const SRC = 'orq-preview://run/r1/art/modelos/cofre.glb';

describe('SPEC-100 · visor de modelos 3D', () => {
  it('[R100.3] solo acepta un modelo del protocolo de vistas previas con un formato conocido', () => {
    expect(parseViewerHash(new URL(viewerUrl(SRC, 'glb')).hash)).toEqual({ src: SRC, format: 'glb', thumb: false });
    expect(parseViewerHash(`#src=${encodeURIComponent('orq-preview://live/r1/a.obj')}&format=obj`)).toMatchObject({ format: 'obj' });
    for (const bad of [
      `#src=${encodeURIComponent('https://x.y/a.glb')}&format=glb`,
      `#src=${encodeURIComponent('file:///C:/a.glb')}&format=glb`,
      `#src=${encodeURIComponent('orq-preview://viewer/model.js')}&format=glb`,
      `#src=${encodeURIComponent('orq-preview://run/r1/../x.glb')}&format=glb`,
      `#src=${encodeURIComponent(SRC)}&format=fbx`,
      '#',
    ]) {
      expect(parseViewerHash(bad)).toBeUndefined();
    }
  });

  it('[R100.3] cuenta triángulos, materiales distintos y medidas para el pie', () => {
    const mat = new MeshBasicMaterial();
    const g = new Group();
    g.add(new Mesh(new BoxGeometry(2, 1, 1), mat), new Mesh(new BoxGeometry(1, 1, 1), [mat, new MeshBasicMaterial()]));
    const s = sceneStats(g);
    expect(s.triangles).toBe(24);
    expect(s.materials).toBe(2);
    expect(s.size).toEqual([2, 1, 1]);
    expect(formatSize(...s.size)).toBe('2.00 × 1.00 × 1.00');
    expect(sceneStats(new Group()).triangles).toBe(0);
  });

  it('[R100.3] lee un .obj resolviendo su carpeta; sin .mtl se ve con material neutro', async () => {
    expect(baseOf('orq-preview://run/r1/art/m/roca.obj')).toBe('orq-preview://run/r1/art/m/');
    expect(mtllibsOf('mtllib roca.mtl\nv 0 0 0')).toEqual(['roca.mtl']);
    const obj = await loadModel('orq-preview://run/r1/art/roca.obj', 'obj', async () => 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n');
    expect(sceneStats(obj).triangles).toBe(1);
  });

  it('[R100.3] la vista previa de un modelo es el visor en un marco aislado', () => {
    const preview: FilePreview = { path: 'modelos/cofre.glb', kind: 'model', format: 'glb', url: SRC, source: 'run' };
    render(<PreviewBody preview={preview} />);
    const frame = screen.getByTitle('Modelo 3D') as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.getAttribute('src')).toBe(viewerUrl(SRC, 'glb'));
    expect(frame.getAttribute('src')).not.toContain('thumb=1');
  });

  it('[R100.4] la miniatura es el visor con thumb=1 y la ficha lleva el icono de 3D', () => {
    const preview: FilePreview = { path: 'cofre.glb', kind: 'model', format: 'glb', url: SRC, source: 'run' };
    render(<PreviewBody preview={preview} thumb />);
    expect(parseViewerHash(new URL((screen.getByTitle('Modelo 3D') as HTMLIFrameElement).src).hash)).toMatchObject({ thumb: true });
    for (const f of ['a.glb', 'b.GLTF', 'c.obj', 'd.stl']) expect(fileKind(f)).toBe('model');
    expect(fileKind('a.png')).toBe('image');
    expect(fileKind('a.json')).toBe('web');
  });

  it('[R100.1] un modelo de más de 100 MB dice que se abra fuera', () => {
    render(<PreviewBody preview={{ path: 'enorme.glb', kind: 'other', tooLarge: true }} />);
    expect(screen.getByText(/más de 100 MB/)).toBeTruthy();
  });
});
