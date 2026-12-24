import { usageFields, type TransformUsage } from '@orquestador/core';
import { baseOptions } from './connection';
import type { DeciderDeps } from './decider';
import { explainThrown } from './errors';
import { MessageMapper } from './mapper';
import { extractJson } from './once';
import { createReadPolicy } from './read-policy';
import { guardedPolicy } from './workfolder';

/** Herramientas de los agentes internos que consultan el proyecto: leer y buscar, nada más [R106.5][R105.6]. */
export const READONLY_TOOLS = ['Read', 'Glob', 'Grep'] as const;
const MAX_TURNS = 40;

export interface ReadonlyQuery {
  model: string;
  system: string;
  prompt: string;
  /** Carpeta en la que trabaja. */
  root: string;
  /** Otras carpetas que puede leer. */
  readRoots: readonly string[];
  maxTurns?: number;
}

/** Una consulta con los archivos en solo lectura: sin escribir, sin terminal, sin red y sin MCP [R106.5][R105.6]. */
export async function readonlyQuery(d: DeciderDeps, q: ReadonlyQuery, signal: AbortSignal): Promise<{ text: string; usage?: TransformUsage; nearLimit: boolean }> {
  const settings = d.settings();
  const apiKey = await d.apiKey();
  const { decideRead } = createReadPolicy({
    root: q.root,
    // Fuera de las carpetas se deniega: no hay a quién preguntar.
    level: 'readonly',
    ask: async () => 'Denegar',
    backup: async () => undefined,
    readRoots: [...q.readRoots],
    ...(d.appDataDir ? { protectedDirs: [d.appDataDir] } : {}),
  });
  const guard = guardedPolicy(async (tool, input) =>
    (READONLY_TOOLS as readonly string[]).includes(tool) ? decideRead(input) : { behavior: 'deny', message: 'Solo puedes leer y buscar en los archivos del proyecto.' },
  );
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) controller.abort();
  const mapper = new MessageMapper(apiKey);
  let text: string | undefined;
  let usage: TransformUsage | undefined;
  let nearLimit = false;
  try {
    const options = {
      ...baseOptions({ settings, apiKey, cwd: q.root, model: q.model, maxTurns: q.maxTurns ?? MAX_TURNS, controller, toolList: READONLY_TOOLS, canUseTool: guard.canUseTool }),
      // Las lecturas también pasan por la política: los secretos no se leen.
      ...(settings.engine === 'codex' ? { compactRead: true } : {}),
      allowedTools: [],
      hooks: { PreToolUse: [{ hooks: [guard.hook] }] },
      strictMcpConfig: true,
      systemPrompt: q.system,
    };
    for await (const msg of d.query({ prompt: q.prompt, options })) {
      // Claude avisa de que queda poco de la suscripción [R105.20].
      if (msg.type === 'rate_limit_event' && msg.rate_limit_info && msg.rate_limit_info.status !== 'allowed') nearLimit = true;
      for (const ev of mapper.map(msg)) {
        if (ev.type === 'result') text = ev.text;
        if (ev.type === 'usage') usage = usageFields(ev);
      }
    }
  } catch (e) {
    throw explainThrown(e, apiKey);
  } finally {
    signal.removeEventListener('abort', abort);
  }
  return { text: text ?? '', ...(usage ? { usage } : {}), nearLimit };
}

/** El objeto JSON que tiene `key`, aunque antes haya texto con otras llaves. */
export function jsonWith(text: string, key: string): Record<string, unknown> | undefined {
  for (let i = text.indexOf('{'); i >= 0; i = text.indexOf('{', i + 1)) {
    const obj = extractJson(text.slice(i));
    if (obj && key in obj) return obj;
  }
  return undefined;
}
