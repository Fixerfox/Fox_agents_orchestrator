import { promises as fs } from 'node:fs';
import path from 'node:path';
import { OBSERVATIONS_VERSION, observationsMarkdown, observationsName, type ObservationDoc, type ObservationRepository, type StoredObservations } from '@orquestador/core';
import { StoreError } from './errors';
import { atomicWrite } from './fs-util';
import type { ProjectPaths } from './paths';
import { readVersioned, writeVersioned, type VersionedSpec } from './versioned-json';

const spec: VersionedSpec = { kind: 'observaciones', current: OBSERVATIONS_VERSION };
const FOLDER = 'observaciones';
/** Documentos que se miran para saber si algo ya se vio o se descartó. */
const LIST_MAX = 50;
/** Un `events.jsonl` largo entra; un vídeo no. */
const EVIDENCE_MAX_BYTES = 64 * 1024 * 1024;

/** La carpeta, comprobada de verdad: nada se escribe fuera de ella. No va a git: es de cada equipo [R105.12]. */
async function folder(paths: ProjectPaths): Promise<string> {
  const dir = path.join(paths.orq, FOLDER);
  await fs.mkdir(dir, { recursive: true });
  if ((await fs.realpath(dir)) !== path.join(await fs.realpath(paths.orq), FOLDER)) throw new StoreError('outside-root', 'La carpeta de las observaciones no está donde debe');
  // Un documento que cambia a mitad de la ejecución no debe entrar en el commit de un agente.
  await fs.writeFile(path.join(dir, '.gitignore'), '*\n', { flag: 'wx' }).catch(() => undefined);
  return dir;
}

const inside = (file: string, root: string) => {
  const rel = path.relative(root, file);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};

/** Lo que apunta el Observador, en `.orquestador/observaciones/` [R105.12]. */
export function observationsOf(paths: ProjectPaths, workFolder: () => Promise<string>): ObservationRepository {
  const names = async (): Promise<string[]> => {
    const all = await fs.readdir(path.join(paths.orq, FOLDER)).catch(() => [] as string[]);
    return all.filter((n) => n.endsWith('.json')).sort().reverse();
  };
  const read = async (name: string): Promise<StoredObservations | undefined> => {
    try {
      const { data } = await readVersioned<ObservationDoc>(path.join(paths.orq, FOLDER, name), spec);
      return Array.isArray(data.findings) ? { doc: data, file: `.orquestador/${FOLDER}/${name.replace(/\.json$/, '.md')}` } : undefined;
    } catch {
      // Uno dañado no impide ver los demás ni seguir observando.
      return undefined;
    }
  };
  return {
    async load(runId) {
      const short = observationsName({ runId, diagramName: 'x', startedAt: '' }).split('-').pop()!;
      for (const name of await names()) {
        if (!name.endsWith(`-${short}.json`)) continue;
        const found = await read(name);
        if (found?.doc.runId === runId) return found;
      }
      return undefined;
    },
    async list() {
      const docs = await Promise.all((await names()).slice(0, LIST_MAX).map(read));
      return docs.filter((d): d is StoredObservations => d !== undefined).sort((a, b) => b.doc.startedAt.localeCompare(a.doc.startedAt));
    },
    async save(doc) {
      const dir = await folder(paths);
      const name = observationsName(doc);
      await writeVersioned(path.join(dir, `${name}.json`), { ...doc }, spec);
      await atomicWrite(path.join(dir, `${name}.md`), observationsMarkdown(doc));
      return { doc, file: `.orquestador/${FOLDER}/${name}.md` };
    },
    async readEvidence(file, codeFolder) {
      const roots = [await workFolder(), paths.root, ...(codeFolder ? [codeFolder] : [])];
      for (const root of roots) {
        const abs = path.resolve(root, file);
        try {
          const [real, base] = [await fs.realpath(abs), await fs.realpath(root)];
          if (!inside(real, base)) continue;
          const st = await fs.stat(real);
          if (st.isFile() && st.size <= EVIDENCE_MAX_BYTES) return await fs.readFile(real, 'utf8');
        } catch {
          /* no está en esta carpeta: se prueba la siguiente */
        }
      }
      return undefined;
    },
    runDir: (runId) => paths.runDir(runId),
  };
}
