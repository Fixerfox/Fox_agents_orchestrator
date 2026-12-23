import { RecordList } from '../common';
import { useEffect, useRef, useState } from 'react';
import { inheritedRecords, type TeamChat, type TeamLimits } from '@orquestador/core';
import type { StudioRequest, StudioView } from '@orquestador/editor';
import type { StudioCall } from './StudioPanel';

const status: Record<string, string> = {
  approval: 'Pendiente de aprobación', running: 'En ejecución', paused: 'En pausa', completed: 'Completado',
  cancelled: 'Cancelado', succeeded: 'Completado', failed: 'Fallido', planning: 'Organizando el equipo…',
  question: 'Necesita una respuesta', blocked: 'Detenido', interrupted: 'Interrumpido', waiting: 'En espera',
};
const fields = [['parallel', 'En paralelo', 1, 8], ['depth', 'Profundidad', 0, 5], ['rounds', 'Tandas', 1, 8], ['tokens', 'Tokens', 100, 5000000]] as const;

export function TeamPanel({ agents, call, onRun, notify }: {
  agents: { id: string; name: string }[]; call: StudioCall; onRun: (id: string) => void; notify: (text: string) => void;
}) {
  const [view, set] = useState<StudioView>();
  const [limits, configure] = useState<TeamLimits>({ mode: 'assisted', parallel: 3, depth: 2, rounds: 5, tokens: 200000, allowed: agents.slice(0, 100).map(a => a.id) });
  const [text, write] = useState('');
  const [busy, wait] = useState(false);
  const [fresh, create] = useState(false);
  const [name, rename] = useState('');
  const [selected, inspect] = useState('');
  const seq = useRef(0);
  const chat = fresh ? undefined : view?.chat;
  const ended = !!chat && ['completed','cancelled','blocked'].includes(chat.status);
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      const current = seq.current;
      const result = await call({ action: 'team' });
      if (alive && result && current === seq.current) set(result);
    };
    void poll();
    const timer = setInterval(() => { if (!fresh && !ended && !busy) void poll(); }, 1400);
    return () => { alive = false; clearInterval(timer); };
  }, [fresh, ended, busy]);
  const send = async (request: StudioRequest) => {
    seq.current++;
    notify('');
    wait(true);
    try {
      const result = await call(request);
      if (!result) return;
      if (request.action === 'save') { notify('Flujo guardado en ' + (request.global ? 'la biblioteca global.' : 'el proyecto.')); return; }
      set(result);
      create(false);
      if (request.action === 'start' || request.action === 'reply') write('');
    } finally { wait(false); }
  };
  if (!view) return <p>Recuperando conversación…</p>;
  const pending = view.pending?.[0];
  const canReply = !!pending || chat?.status === 'approval' || chat?.status === 'question';
  const compose = <form className="orq-team-compose" onSubmit={e => {
    e.preventDefault();
    if (busy || !text.trim()) return;
    void send(chat ? { action: 'reply', text, ...(pending ? { questionId: pending.questionId } : {}) } : { action: 'start', goal: text, limits });
  }}>
    <textarea aria-label={chat ? 'Responder al equipo' : 'Objetivo del equipo'} placeholder={chat ? 'Responde o pide cambios en el plan…' : 'Describe qué necesitas y cómo comprobar el resultado…'} maxLength={chat ? 5000 : 10000} required value={text} onChange={e => write(e.target.value)}/>
    <button className="orq-btn" disabled={busy || !text.trim() || (!chat && !limits.allowed.length)}>{chat ? 'Enviar respuesta' : 'Organizar equipo'}</button>
  </form>;
  if (!chat) return <div className="orq-team-grid">
    <article>
      <h2>¿Qué quieres conseguir?</h2>
      <p>El coordinador elige especialistas entre los que marques. Cada tanda usa el motor activo y los permisos de las fichas.</p>
      {compose}
      <h3>Autonomía</h3>
      {([['assisted','Asistido','Revisar cada tanda antes de ejecutarla.'],['guided','Semiautónomo','Consultar decisiones importantes y tareas con escritura.'],['auto','Autónomo','Avanzar dentro de los límites y los permisos concedidos.']] as const).map(([id,title,help]) =>
        <label className="orq-space-row" key={id}><input type="radio" name="autonomy" checked={limits.mode === id} onChange={() => configure({ ...limits, mode: id })}/><span><b>{title}</b><br/>{help}</span></label>)}
      <div className="orq-studio-actions">{fields.map(([id,label,min,max]) => <label key={id}>{label}<br/><input type="number" min={min} max={max} value={limits[id]} onChange={e => configure({ ...limits, [id]: Math.min(max, Math.max(min, Math.trunc(Number(e.target.value)))) })}/></label>)}</div>
    </article>
    <aside><h3>Equipo disponible · {limits.allowed.length}</h3>
      {!agents.length && <p>Crea o importa agentes desde la biblioteca para empezar.</p>}
      {agents.map(a => <label className="orq-space-row" key={a.id}><input type="checkbox" checked={limits.allowed.includes(a.id)} onChange={e => configure({ ...limits, allowed: e.target.checked ? [...limits.allowed, a.id] : limits.allowed.filter(id => id !== a.id) })}/>{a.name}</label>)}
    </aside>
  </div>;
  return <>
    <div className="orq-studio-actions">
      <strong>{status[chat.status]}</strong>
      <span>{chat.tokens.toLocaleString('es')} / {chat.limits.tokens.toLocaleString('es')} tokens · {chat.rounds.length} / {chat.limits.rounds} tandas</span>
      {chat.status === 'approval' && <button className="orq-btn" disabled={busy} onClick={() => void send({ action: 'approve' })}>Aprobar tanda</button>}
      {['running','paused'].includes(chat.status) && <button className="orq-btn" disabled={busy} onClick={() => void send({ action: chat.status === 'paused' ? 'resume' : 'pause' })}>{chat.status === 'paused' ? 'Reanudar' : 'Pausar'}</button>}
      {ended ? <button className="orq-btn" onClick={() => { create(true); inspect(''); write(''); }}>Nuevo objetivo</button> : <button className="orq-btn" disabled={busy} onClick={() => void send({ action: 'cancel' })}>Cancelar</button>}
    </div>
    <div className="orq-team-grid">
      <article><h3>Conversación</h3>
        {chat.messages.map((m,i) => <div className={'orq-team-msg ' + m.by} key={i}><strong>{m.by === 'user' ? 'Tú' : 'Coordinador'}</strong><p>{m.text}</p></div>)}
        {pending && <div className="orq-team-msg"><strong>{pending.nodeId}</strong><p>{pending.text}</p>{pending.options?.map(o => <button key={o} className="orq-btn" onClick={() => write(o)}>{o}</button>)}</div>}
        {canReply && compose}
        {ended && chat.rounds.some(r => r.runId) && <><h3>Reutilizar como flujo</h3>
          <p>Revisa las tareas antes de compartirlas. No se copian las respuestas.</p>
          <input value={name} onChange={e => rename(e.target.value)} maxLength={60} placeholder="Nombre del flujo" aria-label="Nombre del flujo"/>
          <div className="orq-studio-actions">{[false,true].map(global => <button className="orq-btn" key={String(global)} disabled={busy || !name.trim()} onClick={() => void send({ action: 'save', name, global })}>{global ? 'Guardar global' : 'Guardar en proyecto'}</button>)}</div>
        </>}
      </article>
      <TeamGraph chat={chat} agents={agents} selected={selected} inspect={inspect} onRun={onRun}/>
    </div>
  </>;
}

function TeamGraph({ chat, agents, selected, inspect, onRun }: { chat: TeamChat; agents: { id: string; name: string }[]; selected: string; inspect: (id: string) => void; onRun: (id: string) => void }) {
  return <aside><h3>Equipo en vivo</h3>
    {!chat.rounds.length && <p>Las tareas aparecerán cuando el coordinador proponga una tanda.</p>}
    {chat.rounds.map((r,i) => <section key={i} className="orq-wave">
      <div className="orq-studio-actions"><strong>Tanda {i+1} · {status[r.status] ?? r.status}</strong>
        {r.runId && <button className="orq-btn orq-btn--small" onClick={() => onRun(r.runId!)}>Abrir ejecución</button>}</div>
      {r.tasks.map(t => {
        const records = r.records.filter(e => e.taskId === t.id);
        const state = [...records].reverse().find(e => e.kind === 'result' || e.kind === 'issue')?.status ?? (records.length ? 'running' : r.status === 'running' ? 'waiting' : r.status);
        return <div key={t.id} className="orq-team-task">
          <button aria-expanded={selected === t.id} onClick={() => inspect(selected === t.id ? '' : t.id)}>
            <small>{t.dependsOn.length ? t.dependsOn.join(' + ') + ' → ' : ''}{t.id} · {status[state] ?? state}</small>
            <strong>{agents.find(a => a.id === t.agentId)?.name ?? t.agentId}</strong>
            <span>{t.task}</span>
          </button>
          {selected === t.id && <><p>{t.parent ? 'Delegada por ' + t.parent : 'Asignada por el coordinador'}</p>
            <details><summary>Antecedentes</summary><RecordList records={inheritedRecords(t, chat.rounds)}/></details>
            <RecordList records={records}/></>}
        </div>;
      })}
    </section>)}
  </aside>;
}
