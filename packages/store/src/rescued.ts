import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { RescuedSpace } from '@orquestador/core';

/** Lo rescatado de las ramas sin juntar de una ejecución, por id de espacio [R108.7]. */
export async function readRescued(runDir: string): Promise<Record<string, RescuedSpace>> {
  const dir = path.join(runDir, 'rescued');
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return {};
  }
  const out: Record<string, RescuedSpace> = {};
  for (const name of names.filter((n) => n.endsWith('.json'))) {
    try {
      const file = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8')) as { spaceId?: unknown; deleted?: unknown };
      const id = name.slice(0, -'.json'.length);
      if (file.spaceId !== id) continue;
      const deleted = Array.isArray(file.deleted) ? file.deleted.filter((d): d is string => typeof d === 'string') : [];
      out[id] = { dir: path.join(dir, id), deleted };
    } catch {
      /* registro roto: se ignora */
    }
  }
  return out;
}
