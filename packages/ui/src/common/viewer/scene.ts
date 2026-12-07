import { Box3, BufferGeometry, Mesh, MeshStandardMaterial, Vector3, type Material, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import type { ModelFormat } from './params';

export interface ModelStats {
  triangles: number;
  materials: number;
  /** Medidas de la caja que lo envuelve (x, y, z). */
  size: [number, number, number];
}

/** Triángulos, materiales distintos y medidas de lo que se va a dibujar [R100.3]. */
export function sceneStats(root: Object3D): ModelStats {
  let triangles = 0;
  const materials = new Set<Material>();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry as BufferGeometry;
    const count = g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0);
    triangles += Math.floor(count / 3);
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) if (m) materials.add(m);
  });
  const box = new Box3().setFromObject(root);
  const v = box.isEmpty() ? new Vector3() : box.getSize(new Vector3());
  return { triangles, materials: materials.size, size: [v.x, v.y, v.z] };
}

/** Carpeta de una dirección, para resolver lo que nombra el modelo (.bin, .mtl, texturas) [R100.2]. */
export const baseOf = (url: string): string => url.slice(0, url.lastIndexOf('/') + 1);

/** Las `mtllib` de un `.obj` [R100.2]. */
export const mtllibsOf = (obj: string): string[] => [...obj.matchAll(/^[ \t]*mtllib[ \t]+(.+?)[ \t]*$/gm)].map((m) => m[1]!);

/** Lee un modelo del protocolo de vistas previas como una escena de three.js [R100.3]. */
export async function loadModel(src: string, format: ModelFormat, fetchText: (url: string) => Promise<string> = defaultFetchText): Promise<Object3D> {
  const base = baseOf(src);
  if (format === 'glb' || format === 'gltf') return (await new GLTFLoader().loadAsync(src)).scene;
  if (format === 'stl') {
    const geo = await new STLLoader().loadAsync(src);
    geo.computeVertexNormals();
    return new Mesh(geo, new MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.6, metalness: 0.1 }));
  }
  const text = await fetchText(src);
  const loader = new OBJLoader();
  const lib = mtllibsOf(text)[0];
  if (lib) {
    // Sin .mtl el modelo se ve igual, con material neutro.
    const mtl = await new MTLLoader().setResourcePath(base).loadAsync(base + lib).catch(() => undefined);
    if (mtl) {
      mtl.preload();
      loader.setMaterials(mtl);
    }
  }
  return loader.parse(text);
}

async function defaultFetchText(url: string): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}
