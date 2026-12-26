import type { PendingQuestion, TeamChat, TeamRound, TeamTask, WorkRecord } from '@orquestador/core';

export interface TaskProgress {
  task: TeamTask;
  round: TeamRound;
  number: number;
  name: string;
  stage: string;
  records: WorkRecord[];
  result?: WorkRecord;
  previous: WorkRecord[];
  started: boolean;
  incoming: TaskLink[];
  outgoing: TaskLink[];
  questions: PendingQuestion[];
}
export interface TaskLink {
  source: TaskProgress;
  target: TaskProgress;
  relation: string;
  resource?: string;
  fields: { key: string; state: string; value?: string }[];
  waiting: boolean;
}

export const stages: Record<string,string> = {
  approval: 'Por aprobar', working: 'Trabajando', tool: 'Usando herramienta', checking: 'Comprobando',
  reviewing: 'En revisión', question: 'Necesita una respuesta', waiting: 'En espera', queued: 'En cola',
  paused: 'En pausa', cancelled: 'Cancelada', succeeded: 'Completada', failed: 'Fallida', interrupted: 'Interrumpida',
  skipped: 'Omitida', unmet: 'Rechazada', unknown: 'Sin datos', blocked: 'Bloqueada',
};
export const activeStage = (stage: string) => ['working','tool','checking','reviewing'].includes(stage);
export const failedStage = (stage: string) => ['failed','interrupted','cancelled','skipped','blocked','unmet'].includes(stage);
const terminal = (stage: string) => stage === 'succeeded' || failedStage(stage);
const object = (value: unknown): value is Record<string,unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

function receivedOutputs(row: TaskProgress) {
  const data = new Map<string,Record<string,unknown>>();
  if (!row.started || !row.task.received) return data;
  try {
    const records: unknown = JSON.parse(row.task.received);
    if (Array.isArray(records)) for (const r of records) {
      if (!object(r) || typeof r.taskId !== 'string' || r.kind !== 'result' || r.status === 'failed' ||
          !object(r.declared) || !object(r.declared.outputs)) continue;
      data.set(r.taskId,r.declared.outputs);
    }
  } catch { /* La vista del registro original permite examinar una entrega antigua o dañada. */ }
  return data;
}

// Solo se proyectan las claves solicitadas. Una salida de la fuente por sí sola no acredita recepción.
function fieldsFor(source: TaskProgress, keys: string[], received?: Record<string,unknown>): TaskLink['fields'] {
  const outputs = source.result?.declared?.outputs;
  return keys.map(key => {
    const sent = received && Object.hasOwn(received,key);
    const ready = source.stage === 'succeeded' && object(outputs) && Object.hasOwn(outputs,key);
    const value = sent ? received[key] : ready ? outputs[key] : undefined;
    const state = sent ? 'Recibido' : ready ? 'Disponible' : terminal(source.stage) ? 'Sin dato' : 'Pendiente';
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return { key, state, ...(text !== undefined && {value: text.length > 100 ? text.slice(0,97) + '…' : text}) };
  });
}

function sharedResource(from: TeamTask, to: TeamTask) {
  const normalized = (s:string) => s.normalize('NFC').toLowerCase();
  const files = to.writes?.filter(f => from.writes?.some(g => normalized(f) === normalized(g))) ?? [];
  const servers = to.profile?.mcp?.filter(id => from.profile?.mcp?.includes(id)) ?? [];
  return [...files, ...servers.map(id => 'MCP · ' + (to.profile?.servers?.find(s => s.id === id)?.name ?? id))].join(', ');
}

function stageOf(row: TaskProgress, chat: TeamChat) {
  const { task, round, result } = row;
  const phase = round.activity?.[task.id]?.stage;
  if (result?.status && terminal(result.status)) return result.status;
  if (phase && terminal(phase)) return phase;
  if (failedStage(round.status)) return round.status;
  if (round.status === 'succeeded') return 'unknown';
  if (chat.status === 'cancelled' || chat.status === 'blocked') return chat.status;
  if (row.questions.length) return 'question';
  if (round.status === 'approval') return 'approval';
  if (round.status === 'paused' || chat.status === 'paused') return 'paused';
  if (phase && (activeStage(phase) || phase === 'question')) return phase;
  if (row.incoming.some(link => link.waiting && failedStage(link.source.stage))) return 'blocked';
  if (row.incoming.some(link => link.waiting)) return 'waiting';
  if (phase === 'waiting' || phase === 'queued') return 'queued';
  return 'unknown';
}

/** El plan referencia solo tareas anteriores, incluidas las que preceden dentro de una misma tanda. */
export function teamProgress(chat: TeamChat, agents: { id: string; name: string }[], pending: PendingQuestion[] = []) {
  const rows = new Map<string,TaskProgress>();
  const catalog = new Map(agents.map(a => [a.id, a.name]));
  chat.rounds.forEach((round,i) => {
    const byId = new Map<string,WorkRecord[]>();
    for (const r of round.records) {
      const list = byId.get(r.taskId) ?? [];
      list.push(r);
      byId.set(r.taskId,list);
    }
    for (const task of round.tasks) {
      const records = byId.get(task.id) ?? [];
      const activity = round.activity?.[task.id];
      const previous = records.filter(r => !r.path.length && (r.kind === 'result' || r.kind === 'issue')).sort((a,b) => a.seq - b.seq);
      const last = previous.at(-1);
      const retrying = last && ((activity?.attempt ?? 0) > last.attempt || records.some(r=>r.kind === 'task' && r.seq > last.seq && r.attempt > last.attempt));
      const result = retrying ? undefined : previous.pop();
      const row: TaskProgress = {
        task, round, number: i+1, records, result, previous, incoming: [], outgoing: [], stage: 'unknown',
        name: task.temporary?.name ?? task.profile?.name ?? catalog.get(task.agentId) ?? task.agentId,
        started: !!activity?.attempt || records.some(r=>r.kind==='task' || r.kind==='action' || r.kind==='result' && r.status==='succeeded'),
        questions: round === chat.rounds.at(-1) ? pending.filter(q=>q.nodeId===task.id) : [],
      };
      const received = receivedOutputs(row);
      function connect(link: TaskLink) {
        row.incoming.push(link);
        link.source.outgoing.push(link);
      }
      const inputs = [...(task.inputs ?? []), ...(task.after ?? [])];
      const sources = new Set([...task.dependsOn,...inputs.map(x=>x.taskId),task.parent,task.retryOf,task.reviewOf]);
      for (const id of sources) {
        const source = id && rows.get(id);
        if (!source) continue;
        const relation = task.reviewOf === id ? 'Revisión' : task.retryOf === id ? 'Sustitución' : task.parent === id ? 'Delegación' : 'Entrega';
        const fields = fieldsFor(source, inputs.find(x=>x.taskId===id)?.outputs ?? [], received.get(id));
        const waiting = !row.started && relation !== 'Sustitución' && (source.stage !== 'succeeded' || fields.some(f=>f.state==='Sin dato'));
        connect({source,target:row,relation,fields,waiting});
      }
      for (const id of task.waitFor ?? []) {
        const source = rows.get(id);
        if (source) connect({source,target:row,relation:'Recurso compartido',resource:sharedResource(source.task,task),fields:[],
          waiting:!row.started && source.stage !== 'succeeded'});
      }
      row.stage = stageOf(row,chat);
      rows.set(task.id,row);
    }
  });
  return [...rows.values()];
}

export function progressText(rows: TaskProgress[]) {
  const count = (test: (stage:string)=>boolean, one:string, many:string) => {
    const n = rows.filter(r=>test(r.stage)).length;
    return n ? n + ' ' + (n===1 ? one : many) : '';
  };
  return [rows.length + (rows.length === 1 ? ' tarea' : ' tareas'), count(s=>s==='succeeded','completada','completadas'),
    count(activeStage,'activa','activas'), count(s=>s==='question','pregunta','preguntas'),
    count(s=>s==='waiting','en espera','en espera'), count(s=>s==='queued','en cola','en cola'),
    count(s=>s==='approval','por aprobar','por aprobar'), count(s=>s==='paused','en pausa','en pausa'),
    count(failedStage,'sin completar','sin completar'), count(s=>s==='unknown','sin datos','sin datos')].filter(Boolean).join(' · ');
}

export function waitReason(row: TaskProgress) {
  if (row.stage !== 'waiting' && row.stage !== 'blocked') return '';
  return row.incoming.filter(link=>link.waiting).map(link => {
    const keys = link.fields.filter(f=>f.state==='Pendiente'||f.state==='Sin dato').map(f=>f.key);
    const reason = link.resource !== undefined ? 'Recurso compartido' + (link.resource ? ' · ' + link.resource : '') : keys.join(', ') || link.relation;
    return reason + ' · ' + link.source.name + (failedStage(link.source.stage) ? ' · '+stages[link.source.stage] : '');
  }).join(' / ');
}
