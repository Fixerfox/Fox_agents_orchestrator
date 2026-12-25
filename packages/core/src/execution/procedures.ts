import type { Recollection } from './recall';
import type { WorkRecord } from './records';

/** Solo identificadores de controles configurados y archivos observados, sin contenido ni instrucciones. */
export function procedureSignals(records: WorkRecord[], accepted: boolean): Recollection[] {
  const groups = new Map<string,WorkRecord[]>();
  for (const r of records) {
    if (!r.agentId || r.agentId.startsWith('temp-') || !Array.isArray(r.path) || r.path.length) continue;
    const key = JSON.stringify([r.runId,r.taskId,r.agentId,r.attempt]);
    const list = groups.get(key) ?? [];
    list.push(r);
    groups.set(key,list);
  }
  const out: Recollection[] = [];
  for (const list of groups.values()) {
    const { runId: source, taskId, agentId } = list[0]!;
    const files = list.filter(r => r.kind === 'artifact' && r.data?.['uncertain'] === false && r.data['path'] === r.summary);
    const dependencies = [...new Set(files.map(r => r.summary))].sort();
    const results = list.filter(r => r.kind === 'result' && r.status === 'succeeded');
    const eligible = accepted && results.length === 1 && dependencies.length && dependencies.length <= 16 &&
      !list.some(r => r.kind === 'issue' || r.data?.['uncertain'] || r.supervisor?.alerts.length ||
        ['issues','questions','requests'].some(k => Array.isArray(r.declared?.[k]) && r.declared[k].length));
    const checks = new Map<string,boolean>();
    for (const r of list) {
      const id = r.data?.['checkId'];
      if (r.kind === 'validation' && typeof id === 'string' && /^[a-zA-Z0-9._:-]{1,100}$/.test(id))
        checks.set(id,r.status === 'passed');
    }
    for (const [control,passed] of checks) {
      if (passed && (!eligible || [...checks.values()].includes(false))) continue;
      out.push({ kind:'procedure',source,agentId,taskId,control, text: 'Al cambiar ' + dependencies.join(', ').slice(0,320) +
        ' se comprobó ' + control, ...(passed ? { dependencies } : { invalidates: true }) });
    }
  }
  return out;
}
