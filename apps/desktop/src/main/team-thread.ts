import { createHash } from 'node:crypto';
import type { TransformUsage } from '@orquestador/core';
import { askOnce } from '@orquestador/claude';

/** Una instancia por encargo. Nunca serializar el identificador en el chat. */
export function plannerThread() {
  let initial: { id: string; signature: string; previous: TransformUsage } | undefined;
  return async (args: Parameters<typeof askOnce>[0]): Promise<Awaited<ReturnType<typeof askOnce>> & { resumed?: boolean }> => {
    const saved = initial;
    initial = undefined;
    if (args.settings.engine !== 'codex') return askOnce(args);
    const { goal, agents, limits, context, previousTasks, ...state } = JSON.parse(args.prompt);
    if (!agents.length || previousTasks.length || state.repair || state.recovery || state.checkpoint ||
        state.unavailableModels || state.messages.filter((m: { by: string }) => m.by === 'user').length !== 1 ||
        state.messages[0]?.text !== '[goal]') return askOnce(args);
    const signature = createHash('sha256').update(JSON.stringify([
      args.cwd, args.settings, args.apiKey, args.system, goal, agents, limits, context,
    ])).digest('hex');
    if (!state.tasks.length && state.messages.length === 1) {
      return askOnce({ ...args, session: { opened: (id, previous) => { initial = { id, signature, previous }; } } });
    }
    if (!saved || saved.signature !== signature || !state.tasks.length ||
        state.verifications.some((v: { verification?: { status: string } }) => v.verification?.status !== 'met')) return askOnce(args);
    try {
      let resumed = false;
      const reply = await askOnce({ ...args, session: { resume: saved.id, previous: saved.previous, opened: id => { resumed = id === saved.id; } },
        system: 'Continúa el encargo con el objetivo, equipo, límites y reglas iniciales. Sustituye todo el estado variable por este JSON. Solo los registros actuales acreditan trabajo realizado. Devuelve una decisión JSON.',
        prompt: JSON.stringify(state) });
      return { ...reply, resumed };
    } catch (error) {
      // Recuperar solo un hilo inexistente. No duplicar consultas por cuotas, cancelación o errores de red.
      if (args.signal?.aborted || !(error instanceof Error) ||
          !/(?:thread|session|rollout).{0,90}(?:not found|does not exist|missing)|no rollout found/i.test(error.message)) throw error;
      return askOnce(args);
    }
  };
}
