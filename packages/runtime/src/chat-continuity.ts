import { containsSecrets, type TeamChat, type TeamTask } from '@orquestador/core';

export function inspectOutputs(chat: TeamChat, input: string, proposal: Record<string,unknown>, seen: Set<string>) {
  const { taskId, outputs } = proposal;
  const round = chat.rounds.slice(chat.turnStart ?? 0).find(r => r.tasks.some(t => t.id === taskId));
  const result = round?.records.find(r => r.taskId === taskId && r.kind === 'result' && r.status === 'succeeded');
  const projected = JSON.parse(input).records.find((r: { taskId:string; kind:string }) => r.taskId === taskId && r.kind === 'result');
  const data = result?.declared?.['outputs'] as Record<string,unknown> | undefined;
  if (!round || round.status !== 'succeeded' || round.excludedFromReuse || round.verification?.status === 'unmet' ||
      !projected?.truncated || !data || !Array.isArray(outputs) || !outputs.length || outputs.length > 8 ||
      seen.size >= 2 || outputs.some(k => typeof k !== 'string' || !Object.hasOwn(data,k) ||
        Object.hasOwn(projected.declared?.outputs ?? {},k))) throw Error('Consulta fuera de los registros disponibles.');
  const selection = { taskId, outputs: Object.fromEntries([...new Set<string>(outputs)].sort().map(k => [k,data[k]])) };
  const key = JSON.stringify([taskId,Object.keys(selection.outputs)]);
  const text = JSON.stringify(selection);
  if (seen.has(key) || text.length > 12000 || containsSecrets(text)) throw Error('Consulta repetida, sensible o demasiado grande.');
  seen.add(key);
  return selection;
}

// Las claves son identidades en memoria, nunca identificadores del proveedor.
export class ChatKeys {
  private readonly keys = new Map<string, { key: object; signature: string }>();

  allocate(chat: TeamChat, tasks: TeamTask[], context: string) {
    const keys = new Map<string,object>();
    for (const t of tasks) {
      if (!t.profile || t.profile.permission === 'readonly' || t.profile.engine !== 'codex' || t.reviewOf || t.parent || t.temporary ||
          t.requiredMcp || t.profile.mcp?.length || t.profile.servers?.length || t.after || t.retryOf) continue;
      const signature = JSON.stringify([context,t.agentId,t.profile,t.model,t.received]);
      const prior = t.continueOf && this.keys.get(t.continueOf);
      const source = prior && chat.rounds.slice(chat.turnStart ?? 0).find(r => r.tasks.some(x => x.id === t.continueOf));
      let key = {};
      if (prior && prior.signature === signature && source && source.status === 'succeeded' && !source.hadAlerts &&
          !source.excludedFromReuse && !source.guidance?.length && source.verification?.status !== 'unmet' &&
          source.records.some(r => r.taskId === t.continueOf && r.kind === 'result' && r.status === 'succeeded')) {
        key = prior.key;
        this.keys.delete(t.continueOf!);
      }
      keys.set(t.id,key);
      this.keys.set(t.id,{ key,signature });
    }
    return keys;
  }
}

export function followUpKind(chat: TeamChat, t: TeamTask): TeamTask['followUpKind'] {
  const pos = chat.rounds.findIndex(r => r.tasks.some(x => x.id === t.id));
  const history = chat.rounds.slice(chat.turnStart ?? 0,pos).filter(r => r.status === 'succeeded' && !r.excludedFromReuse);
  const prior = history.flatMap(r => r.tasks).filter(x => x.agentId === t.agentId);
  if (pos < 0 || !prior.length || !t.evidence?.delivered) return;
  const correction = history.some(r => r.tasks.some(a =>
    a.reviewOf && prior.some(p => p.id === a.reviewOf) && (t.continueOf === a.reviewOf || t.dependsOn.includes(a.id)) &&
    r.records.some(e => e.taskId === a.id && e.kind === 'result' && Array.isArray(e.declared?.['issues']) && e.declared['issues'].length)));
  if (correction) return 'correction';
  if (prior.some(p => (p.reviewOf && p.reviewOf === t.reviewOf) || p.task === t.task)) return 'repeat';
}
