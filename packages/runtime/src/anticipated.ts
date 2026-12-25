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

/** Los tipos proceden del contrato aprobado, nunca del valor observado. */
function requirements(tasks: unknown, rounds: TeamChat['rounds']) {
  if (!Array.isArray(tasks) || !tasks.length || tasks.length > 8) return;
  const contracts = new Map(rounds.flatMap(r => r.tasks.map(t => [t.id,t.outputTypes] as const)));
  const result: Record<string,Record<string,string>> = Object.create(null);
  for (const task of tasks) {
    if (!Array.isArray(task?.inputs) || !task.inputs.length) return;
    for (const input of task.inputs) {
      const schema = contracts.get(input?.taskId);
      if (!schema || !Array.isArray(input.outputs) || !input.outputs.length) return;
      for (const key of input.outputs) {
        if (typeof key !== 'string' || !Object.hasOwn(schema,key)) return;
        (result[input.taskId] ??= Object.create(null))[key] = schema[key]!;
      }
    }
  }
  return result;
}

export function anticipate(raw: unknown, chat: TeamChat, agents: TeamAgent[]) {
  if (!object(raw) || raw['action'] !== 'work') return;
  const rounds = chat.rounds.slice(chat.turnStart ?? 0);
  const requires = Object.hasOwn(raw,'requires') ? raw['requires'] : requirements(raw['tasks'], rounds);
  if (!object(requires)) return;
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
          t.evidence?.uncertain || t.evidence?.failures.length || result.data?.['contractErrors'] ||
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
    if (chat.limits.profile !== 'exhaustive' && raw['important'] === false && !plan.approval && plan.tasks.length === 1) {
      const review = plan.tasks[0]!;
      const tasks = raw['tasks'];
      const checks = Array.isArray(tasks) && tasks[0]?.unlessChecks;
      if (review.reviewOf && !review.requiredMcp && !review.requiredSkill && review.inputs?.length === 1 &&
          Array.isArray(checks) && checks.length && checks.length <= 16) {
        const records = rounds.at(-1)!.records.filter(r => r.taskId === review.reviewOf);
        const passed = new Set(records.filter(r => r.kind === 'validation' && r.status === 'passed').map(r => r.data?.['checkId']));
        const schema = rounds.at(-1)!.tasks.find(t => t.id === review.reviewOf)?.outputTypes;
        const fields = requires[review.reviewOf];
        if (checks.every(k => {
          if (typeof k !== 'string' || !k.trim()) return false;
          if (!k.startsWith('type:')) return passed.has(k);
          const key = k.slice(5);
          return schema && Object.hasOwn(schema,key) && object(fields) && Object.hasOwn(fields,key) &&
            review.inputs?.[0]?.outputs?.includes(key) && fields[key] === schema[key];
        })) return;
      }
    }
    return plan;
  } catch { return; } // La propuesta obsoleta no debe bloquear una decisión nueva.
}
