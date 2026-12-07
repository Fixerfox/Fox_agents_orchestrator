import { AmbientLight, Box3, Color, DirectionalLight, GridHelper, HemisphereLight, PerspectiveCamera, Scene, Vector3, WebGLRenderer, type Object3D } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { t } from '@orquestador/editor';
import { formatSize, parseViewerHash } from './params';
import { loadModel, sceneStats } from './scene';

/** Visor de modelos 3D, en su propia página dentro de un marco aislado [R100.3][R100.4]. */
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = $('stage');
const status = $('status');
const bar = $('bar');

function say(text: string): void {
  status.textContent = text;
  status.hidden = false;
}

/** Encuadra el modelo: centrado, apoyado en la rejilla y con la cámara a su medida. */
function frame(model: Object3D, camera: PerspectiveCamera, controls: OrbitControls | undefined, grid: GridHelper): () => void {
  const { size } = sceneStats(model);
  const radius = Math.max(...size, 1e-3);
  grid.scale.setScalar(radius / 4);
  const home = new Vector3(radius * 1.2, radius * 0.9, radius * 1.4);
  camera.near = radius / 100;
  camera.far = radius * 100;
  camera.updateProjectionMatrix();
  return () => {
    camera.position.copy(home);
    camera.lookAt(0, size[1] / 2, 0);
    controls?.target.set(0, size[1] / 2, 0);
    controls?.update();
  };
}

async function start(): Promise<void> {
  const params = parseViewerHash(location.hash);
  if (!params) return say(t('viewer.badParams'));
  document.body.classList.toggle('thumb', params.thumb);
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: params.thumb });
  } catch {
    return say(t('viewer.noWebgl'));
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new Scene();
  scene.background = new Color(params.thumb ? 0x2a2d33 : 0x1e2126);
  scene.add(new HemisphereLight(0xffffff, 0x444444, 1.2), new AmbientLight(0xffffff, 0.25));
  const sun = new DirectionalLight(0xffffff, 1.6);
  sun.position.set(3, 5, 4);
  scene.add(sun);
  const grid = new GridHelper(8, 16, 0x5a606b, 0x3a3f48);
  scene.add(grid);
  const camera = new PerspectiveCamera(45, 1, 0.01, 1000);
  const resize = () => {
    const w = stage.clientWidth || 1;
    const h = stage.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  if (!params.thumb) say(t('viewer.loading'));
  let model: Object3D;
  try {
    model = await loadModel(params.src, params.format);
  } catch (e) {
    renderer.dispose();
    return say(t('viewer.loadFailed', { reason: e instanceof Error && e.message ? e.message : String(e) }));
  }
  const stats = sceneStats(model);
  if (stats.triangles === 0) {
    renderer.dispose();
    return say(t('viewer.empty'));
  }
  // Centrado sobre la rejilla.
  const b = new Box3().setFromObject(model);
  const center = b.getCenter(new Vector3());
  model.position.sub(new Vector3(center.x, b.min.y, center.z));
  scene.add(model);
  stage.appendChild(renderer.domElement);
  resize();
  status.hidden = true;

  if (params.thumb) {
    // Una sola imagen y se libera el contexto: diez miniaturas no son diez escenas [R100.4].
    frame(model, camera, undefined, grid)();
    renderer.render(scene, camera);
    const img = document.createElement('img');
    img.alt = t('viewer.title');
    img.src = renderer.domElement.toDataURL('image/png');
    renderer.domElement.replaceWith(img);
    renderer.dispose();
    renderer.forceContextLoss();
    return;
  }

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  const reframe = frame(model, camera, controls, grid);
  reframe();
  $('stats').textContent = t('viewer.stats', { triangles: stats.triangles.toLocaleString('es'), materials: stats.materials, size: formatSize(...stats.size) });
  const reBtn = $<HTMLButtonElement>('reframe');
  reBtn.textContent = t('viewer.reframe');
  reBtn.onclick = reframe;
  const gridBox = $<HTMLInputElement>('grid');
  $('grid-label').textContent = t('viewer.grid');
  gridBox.onchange = () => (grid.visible = gridBox.checked);
  bar.hidden = false;
  new ResizeObserver(resize).observe(stage);
  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });
}

void start().catch((e) => say(t('viewer.loadFailed', { reason: String(e) })));
