import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { modelAssets, previewDir, snapshotStep } from '../src/previews';

describe('recursos de modelos 3D en la copia de un paso', () => {
  let root: string;
  beforeEach(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'orq-model-'));
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('[R100.2] un .gltf nombra sus buffers e imágenes, sin data: ni rutas que salgan', () => {
    const gltf = JSON.stringify({
      buffers: [{ uri: 'casa.bin' }, { uri: 'data:application/octet-stream;base64,AAAA' }],
      images: [{ uri: 'tex/muro%20a.png' }, { uri: '../../fuera.png' }, { uri: 'https://x.y/z.png' }, { bufferView: 1 }],
    });
    expect(modelAssets(gltf, 'modelos/casa.gltf').sort()).toEqual(['modelos/casa.bin', 'modelos/tex/muro a.png']);
    expect(modelAssets('{roto', 'a.gltf')).toEqual([]);
  });

  it('[R100.2] un .obj nombra su .mtl y el .mtl sus texturas (con opciones delante)', () => {
    expect(modelAssets('# x\nmtllib  casa.mtl \nv 0 0 0\n', 'm/casa.obj')).toEqual(['m/casa.mtl']);
    const mtl = 'newmtl a\nmap_Kd muro.png\nmap_Bump -bm 0.5 normal.png\nbump relieve.png\nmap_Ks C:\\abs.png\n';
    expect(modelAssets(mtl, 'm/casa.mtl').sort()).toEqual(['m/muro.png', 'm/normal.png', 'm/relieve.png']);
    expect(modelAssets('mtllib x.mtl', 'nota.txt')).toEqual([]);
  });

  it('[R100.2] snapshotStep copia junto al modelo lo que nombra, en cadena', async () => {
    const work = join(root, 'work');
    const run = join(root, 'run');
    await fs.mkdir(join(work, 'm'), { recursive: true });
    await fs.writeFile(join(work, 'm', 'casa.obj'), 'mtllib casa.mtl\n');
    await fs.writeFile(join(work, 'm', 'casa.mtl'), 'map_Kd muro.png\n');
    await fs.writeFile(join(work, 'm', 'muro.png'), 'png');
    await fs.writeFile(join(work, 'm', 'barco.gltf'), JSON.stringify({ buffers: [{ uri: 'barco.bin' }] }));
    await fs.writeFile(join(work, 'm', 'barco.bin'), 'bin');
    const r = await snapshotStep({ runDir: run, workRoot: work, key: 'a', files: ['m/casa.obj', 'm/barco.gltf'] });
    expect(r.copied.sort()).toEqual(['m/barco.bin', 'm/barco.gltf', 'm/casa.mtl', 'm/casa.obj', 'm/muro.png']);
    expect(await fs.readFile(join(previewDir(run, 'a'), 'm', 'muro.png'), 'utf8')).toBe('png');
  });
});
