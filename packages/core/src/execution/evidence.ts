import type { WorkRecord } from './records';
import type { TeamRound } from './team';

/** Solo eventos del motor, nunca la afirmación del autor. El identificador lo configura el proyecto. */
export function taskEvidence(records: WorkRecord[], auditOf?: string) {
  const checks = new Map<string,boolean>();
  const files = new Set<string>();
  let delivered = false;
  let uncertain = false;
  for (const r of records) {
    if (r.kind === 'result' && r.status === 'succeeded') delivered = true;
    if (r.kind === 'artifact') {
      if (r.data?.['uncertain'] === false && r.data['path'] === r.summary) files.add(r.summary);
      else uncertain = true;
    }
    if (r.kind !== 'validation') continue;
    const id = r.data?.['checkId'];
    checks.set(typeof id === 'string' && id ? id : 'control-' + r.seq, r.status === 'passed');
  }
  return { delivered, ...(auditOf && delivered ? { auditOf } : {}), files: [...files].slice(0,16), uncertain,
    checks: [...checks].filter(([,ok]) => ok).map(([id]) => id).slice(-16),
    failures: [...checks].filter(([,ok]) => !ok).map(([id]) => id).slice(-16) };
}

export function evidenceGap(rounds: TeamRound[]) {
  for (const r of rounds) {
    if (r.verification?.by !== 'planner' || r.excludedFromReuse || r.status !== 'succeeded') continue;
    for (const t of r.tasks) {
      const proof = taskEvidence(r.records.filter(e => e.taskId === t.id));
      if (!proof.delivered || proof.failures.length) return t.id;
    }
  }
}
