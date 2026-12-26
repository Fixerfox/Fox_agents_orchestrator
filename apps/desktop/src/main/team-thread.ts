import { createHash } from 'node:crypto';
import type { TransformUsage } from '@orquestador/core';
import { askOnce } from '@orquestador/claude';

async function measured(args: Parameters<typeof askOnce>[0]) {
  const reply = await askOnce(args);
  return { ...reply, requestSize: { systemChars: args.system.length, promptChars: args.prompt.length, ms: reply.ms } };
}

/** Una instancia por encargo. Nunca serializar el identificador en el chat. */
export function plannerThread() {
  let initial: { id: string; signature: string; previous: TransformUsage; tasks?: unknown[]; checks?: unknown[] } | undefined;
  return async (args: Parameters<typeof askOnce>[0]): Promise<Awaited<ReturnType<typeof measured>> & { resumed?: boolean }> => {
    const saved = initial;
    initial = undefined;
    if (args.settings.engine !== 'codex') return measured(args);
    const { goal, agents, limits, context, previousTasks, ...state } = JSON.parse(args.prompt);
    if (!agents.length || previousTasks.length || state.repair || state.recovery || state.checkpoint ||
        state.unavailableModels || state.messages.filter((m: { by: string }) => m.by === 'user').length !== 1 ||
        state.messages[0]?.text !== '[goal]') return measured(args);
    const signature = createHash('sha256').update(JSON.stringify([
      args.cwd, args.settings, args.apiKey, args.system, goal, agents, limits, context,
    ])).digest('hex');
    if (!state.tasks.length && state.messages.length === 1) {
      return measured({ ...args, session: { opened: (id, previous) => { initial = { id, signature, previous }; } } });
    }
    if (saved?.tasks && (state.tasks.length <= saved.tasks.length || state.verifications.length <= saved.checks!.length ||
        JSON.stringify(state.tasks.slice(0, saved.tasks.length)) !== JSON.stringify(saved.tasks) ||
        JSON.stringify(state.verifications.slice(0, saved.checks!.length)) !== JSON.stringify(saved.checks))) return measured(args);
    if (!saved || !state.verifications.length || saved.signature !== signature || !state.tasks.length ||
        state.verifications.some((v: { state?: { blockers?: unknown[] }; verification?: { by?: string; status: string } }) =>
          v.state?.blockers?.length || v.verification?.status !== 'met' &&
          !(v.verification?.by === 'planner' && v.verification.status === 'unverified'))) return measured(args);
    try {
      let resumed = false;
      const reply = await measured({ ...args, session: { resume: saved.id, previous: saved.previous, opened: (id, previous) => {
        resumed = id === saved.id;
        if (resumed && !saved.tasks) initial = { id, signature, previous, tasks: state.tasks, checks: state.verifications };
      } },
        system: 'Continúa el encargo con el objetivo, equipo, límites y reglas iniciales. Sustituye todo el estado variable por este JSON. Solo los registros actuales acreditan trabajo realizado. Devuelve una decisión JSON.',
        prompt: JSON.stringify(state) });
      return { ...reply, resumed };
    } catch (error) {
      // Recuperar solo un hilo inexistente. No duplicar consultas por cuotas, cancelación o errores de red.
      if (args.signal?.aborted || !(error instanceof Error) ||
          !/(?:thread|session|rollout).{0,90}(?:not found|does not exist|missing)|no rollout found/i.test(error.message)) throw error;
      return measured(args);
    }
  };
}
