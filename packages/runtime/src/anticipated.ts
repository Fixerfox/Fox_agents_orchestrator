import { containsSecrets, teamPlan, type TeamAgent, type TeamChat } from '@orquestador/core';

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function accepts(type: unknown, value: unknown) {
  switch (type) {
    case 'integer': return Number.isSafeInteger(value);
    case 'number': return Number.isFinite(value);
    case 'boolean': return typeof value === 'boolean';
    case 'string': return typeof value === 'string' && !!value.trim();
    case 'array': return Array.isArray(value);
    case 'object': return object(value);
    default: return false;
  }
}

export function future(proposal: unknown, remaining: number) {
  const next = object(proposal) && proposal['next'];
  return Array.isArray(next) && next.length <= Math.min(5, remaining) && !containsSecrets(JSON.stringify(next)) ? next : [];
}

export function anticipate(raw: unknown, chat: TeamChat, agents: TeamAgent[]) {
  if (!object(raw) || raw['action'] !== 'work') return;
  const requires = raw['requires'];
  if (!object(requires)) return;
  const rounds = chat.rounds.slice(chat.turnStart ?? 0);
  const verified = new Map<string, unknown>();
  for (const r of rounds) {
    const pending = r.verification?.by === 'planner' && r.verification.status === 'unverified';
    if (r.status !== 'succeeded' || (!pending && r.verification?.status !== 'met') || r.verification?.forPerson ||
        r.hadAlerts || r.excludedFromReuse || r.guidance?.length || r.records.some(e => e.kind === 'issue' || e.kind === 'question')) return;
    for (const t of r.tasks) {
      const results = r.records.filter(e => e.taskId === t.id && e.kind === 'result');
      const result = results[0];
      if (results.length !== 1 || result?.status !== 'succeeded' || (pending ? result.data?.['coordinated'] !== true || !!result.supervisor :
            result.supervisor?.status !== 'reviewed' || result.supervisor.alerts.length || !result.supervisor.messages.length) ||
          r.records.some(e => e.status === 'failed' || e.data?.['uncertain']) ||
          ['issues', 'questions', 'requests'].some(k => {
            const values = result.declared?.[k];
            return Array.isArray(values) && values.length;
          })) return;
      verified.set(t.id, result.declared?.['outputs']);
    }
  }
  const sources = Object.keys(requires);
  if (!sources.length || !rounds.at(-1)?.tasks.some(t => sources.includes(t.id))) return;
  for (const id of sources) {
    const outputs = verified.get(id), fields = requires[id];
    if (!object(outputs) || !object(fields) || !Object.keys(fields).length ||
        Object.entries(fields).some(([k, type]) => !Object.hasOwn(outputs, k) || !accepts(type, outputs[k]))) return;
  }
  try {
    const plan = teamPlan(raw, chat, agents);
    if (plan.action !== 'work') return;
    for (const task of plan.tasks) {
      if (!task.inputs?.length || task.temporary || task.retryOf ||
          (task.reviewOf && !rounds.at(-1)?.tasks.some(t => t.id === task.reviewOf)) ||
          task.dependsOn.some(id => !task.inputs?.some(i => i.taskId === id))) return;
      for (const input of task.inputs) {
        const fields = requires[input.taskId];
        if (!object(fields) || !input.outputs?.length || input.outputs.some(k => !Object.hasOwn(fields, k))) return;
      }
    }
    return plan;
  } catch { return; } // La propuesta obsoleta no debe bloquear una decisión nueva.
}
