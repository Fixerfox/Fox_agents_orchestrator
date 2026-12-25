import type { TeamAgent, TeamChat, TeamRound, TeamTask } from './team';
import { taskEvidence } from './evidence';

// Solo pistas para decidir. La elegibilidad se comprueba de nuevo al despachar.
export function reviewOptions(round: TeamRound | undefined, agents: TeamAgent[], limits: TeamChat['limits']) {
  if (!round || round.status !== 'succeeded' || round.excludedFromReuse || round.verification?.status === 'unmet') return;
  const reviewers = agents.filter(a => a.permission === 'readonly' && limits.allowed.includes(a.id));
  const options = [];
  for (const task of round.tasks) {
    if (task.reviewOf || !task.profile) continue;
    const source = task.profile;
    const records = round.records.filter(r => r.taskId === task.id);
    const proof = taskEvidence(records);
    if (!proof.delivered) continue;
    const risk = !!(proof.failures.length || proof.uncertain || round.hadAlerts ||
      records.some(r => r.kind === 'issue' || r.kind === 'question' || r.data?.['uncertain'] ||
        ['issues','questions','requests'].some(k => {
          const values = r.declared?.[k];
          return Array.isArray(values) && values.length;
        })));
    const extra = reviewers.filter(a => a.id !== task.agentId).flatMap(a => {
      const skill = a.skills.find(k => !source.skills.includes(k));
      const mcp = a.mcp?.find(k => !source.mcp?.includes(k));
      return skill || mcp ? [{ agentId: a.id, skill, mcp }] : [];
    }).slice(0,3);
    if (!risk && !extra.length && !proof.checks.length) continue;
    const item = { taskId: task.id, risk, checks: proof.checks.slice(-4), extra };
    if (JSON.stringify([...options,item]).length <= 1200) options.push(item);
  }
  return options.length ? options : undefined;
}

export function taskKnowledge(task: TeamTask) {
  if (!task.requiredMcp && !task.requiredSkill) return {};
  const skillIds = task.requiredSkill ? [task.requiredSkill] : undefined;
  return { extra: {
    ...(task.requiredMcp ? { mcpIds: [task.requiredMcp] } : {}),
    ...(skillIds ? { skillIds, required: { skillIds: [...skillIds] } } : {}),
  } };
}
