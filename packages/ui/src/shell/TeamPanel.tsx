import { ChatContext, wantsContext } from './ChatContext';
import { Gallery } from '../runs';
import { AgentAvatar, RecordList } from '../common';
import { useEffect, useRef, useState } from 'react';
import { inheritedRecords, type TeamChat, type TeamLimits, type TeamAgent, type WorkRecord } from '@orquestador/core';
import { galleryItems, type ProjectApi, type StudioRequest, type StudioView } from '@orquestador/editor';
import type { StudioCall } from './StudioPanel';

type Member = Pick<TeamAgent, 'id' | 'name'> & Partial<TeamAgent>;
const permissions = { readonly: 'Solo lectura', ask: 'Preguntar', auto: 'Automático', full: 'Acceso completo' };
function Identity({ agent }: { agent: Member }) {
  const model = agent.model === 'simulated' ? 'Simulado' : agent.model === 'codex-default' ? 'Codex · predeterminado' : agent.model;
  return <span className="orq-team-identity">
    <AgentAvatar name={agent.name} icon={agent.icon} tone={agent.tone} size="sm"/>
    <span><strong>{agent.name}</strong>
      {model && <small>{model}{agent.permission && ' · ' + permissions[agent.permission]}</small>}
    </span>
  </span>;
}

const status: Record<string, string> = {
  working: 'Trabajando', tool: 'Usando herramienta', checking: 'Comprobando', reviewing: 'Revisión del supervisor',
  approval: 'Pendiente de aprobación', running: 'En ejecución', paused: 'En pausa', completed: 'Completado',
  cancelled: 'Cancelado', succeeded: 'Completado', failed: 'Fallido', planning: 'Organizando el equipo…',
  question: 'Necesita una respuesta', blocked: 'Detenido', interrupted: 'Interrumpido', waiting: 'En espera',
};
const fields = [['parallel', 'En paralelo', 1, 8], ['depth', 'Profundidad', 0, 5], ['rounds', 'Tandas', 1, 8], ['tokens', 'Tokens', 100, 5000000]] as const;

export function TeamPanel({ api, agents, call, onRun, notify }: {
  api?: ProjectApi; agents: Member[]; call: StudioCall; onRun: (id: string) => void; notify: (text: string) => void;
}) {
  const [view, set] = useState<StudioView>();
  const [limits, configure] = useState<TeamLimits>({ mode: 'assisted', parallel: 3, depth: 2, rounds: 5, tokens: 200000, allowed: agents.slice(0, 100).map(a => a.id) });
  const [text, write] = useState('');
  const [context, editContext] = useState<string>();
  const [busy, wait] = useState(false);
  const [fresh, create] = useState(false);
  const [name, rename] = useState('');
  const [selected, inspect] = useState('');
  const seq = useRef(0);
  const chat = fresh ? undefined : view?.chat;
  const ended = !!chat && ['completed','cancelled','blocked'].includes(chat.status);
  useEffect(() => {
    if (busy || fresh || ended || (view && !chat)) return;
    let alive = true;
    let loading = false;
    const poll = async () => {
      if (loading) return;
      loading = true;
      const current = seq.current;
      const result = await call({ action: 'team' }).finally(() => { loading = false; });
      if (alive && result && current === seq.current) set(result);
    };
    void poll();
    const timer = setInterval(() => { void poll(); }, 1400);
    return () => { alive = false; clearInterval(timer); };
  }, [fresh, ended, busy, !!view && !chat]);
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
  const compose = context !== undefined ? <ChatContext initial={context} call={call}
    agents={chat ? agents.filter(a => chat.limits.allowed.includes(a.id)) : agents}
    {...(chat ? { chatId: chat.id } : {})}
    close={notice => {
      if (notice) {
        notify(notice);
        if (context === text) write('');
      }
      editContext(undefined);
    }} /> : <form className="orq-team-compose" onSubmit={e => {
    e.preventDefault();
    if (busy || !text.trim()) return;
    if (wantsContext(text)) return editContext(text);
    void send(chat ? { action: 'reply', text, ...(pending ? { questionId: pending.questionId } : {}) } : { action: 'start', goal: text, limits });
  }}>
    <textarea aria-label={chat ? 'Responder al equipo' : 'Objetivo del equipo'} placeholder={chat ? 'Responde o pide cambios en el plan…' : 'Describe qué necesitas y cómo comprobar el resultado…'} maxLength={chat ? 5000 : 10000} required value={text} onChange={e => write(e.target.value)}/>
    <div className="orq-studio-actions">
      <button className="orq-btn" disabled={busy || !text.trim() || (!wantsContext(text) && !chat && !limits.allowed.length)}>{wantsContext(text) ? 'Revisar contexto' : chat ? 'Enviar respuesta' : 'Organizar equipo'}</button>
      <button className="orq-btn" type="button" disabled={busy} onClick={() => editContext(wantsContext(text) ? text : '')}>Contexto</button>
    </div>
  </form>;
  if (!chat) return <div className="orq-team-grid">
    <article>
      <h2>¿Qué quieres conseguir?</h2>
      <p>El coordinador elige especialistas entre los que marques. Cada tanda usa el motor activo y los permisos de las fichas.</p>
      {compose}
      <small>Puedes escribir «Guarda contexto para el proyecto para todos: …» o elegir Contexto.</small>
      <h3>Autonomía</h3>
      {([['assisted','Asistido','Revisar cada tanda antes de ejecutarla.'],['guided','Semiautónomo','Consultar decisiones importantes y tareas con escritura.'],['auto','Autónomo','Avanzar dentro de los límites y los permisos concedidos.']] as const).map(([id,title,help]) =>
        <label className="orq-space-row" key={id}><input type="radio" name="autonomy" checked={limits.mode === id} onChange={() => configure({ ...limits, mode: id })}/><span><b>{title}</b><br/>{help}</span></label>)}
      <div className="orq-studio-actions">{fields.map(([id,label,min,max]) => <label key={id}>{label}<br/><input type="number" min={min} max={max} value={limits[id]} onChange={e => configure({ ...limits, [id]: Math.min(max, Math.max(min, Math.trunc(Number(e.target.value)))) })}/></label>)}</div>
    </article>
    <aside><h3>Equipo disponible · {limits.allowed.length}</h3>
      {!agents.length && <p>Crea o importa agentes desde la biblioteca para empezar.</p>}
      {agents.map(a => <label className="orq-space-row" key={a.id}><input type="checkbox" checked={limits.allowed.includes(a.id)} onChange={e => configure({ ...limits, allowed: e.target.checked ? [...limits.allowed, a.id] : limits.allowed.filter(id => id !== a.id) })}/><span><Identity agent={a}/>{a.description && <span className="orq-team-description">{a.description}</span>}</span></label>)}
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
        {api && chat.rounds.map((r,i) => r.runId && r.media && galleryItems(r.media).length > 0 && (
          <section className="orq-team-msg" key={r.runId}>
            <strong>Entregas visuales · Tanda {i + 1}</strong>
            <Gallery api={api} runId={r.runId} events={r.media} labelOf={id => r.tasks.find(t => t.id === id)?.profile?.name ?? id}/>
          </section>
        ))}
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

function TeamGraph({ chat, agents, selected, inspect, onRun }: { chat: TeamChat; agents: Member[]; selected: string; inspect: (id: string) => void; onRun: (id: string) => void }) {
  return <aside><h3>Equipo en vivo</h3>
    {!chat.rounds.length && <p>Las tareas aparecerán cuando el coordinador proponga una tanda.</p>}
    {chat.rounds.map((r,i) => <section key={i} className="orq-wave">
      <div className="orq-studio-actions"><strong>Tanda {i+1} · {status[r.status] ?? r.status}</strong>
        {r.runId && <button className="orq-btn orq-btn--small" onClick={() => onRun(r.runId!)}>Abrir ejecución</button>}</div>
      {r.verification && <div className="orq-team-review" data-state={r.verification.status}>
        <strong>Supervisor · {r.verification.status === 'met' ? 'Tanda verificada' : r.verification.status === 'unmet' ? 'Requisitos pendientes' : 'Tanda sin verificar'}</strong>
        {r.verification.detail && <p>{r.verification.detail}</p>}
        {r.verification.forPerson && <p><b>Requiere tu intervención</b><br/>{r.verification.forPerson}</p>}
      </div>}
      {r.reason && r.reason !== r.verification?.detail && <p>{r.reason}</p>}
      {r.tasks.map(t => {
        const records = r.records.filter(e => e.taskId === t.id);
        const result = [...records].reverse().find(e => e.kind === 'result' || e.kind === 'issue');
        const member = t.profile ?? agents.find(a => a.id === t.agentId) ?? { id: t.agentId, name: t.agentId };
        const activity = r.activity?.[t.id];
        const state = result?.status ?? activity?.stage ?? (records.length ? 'running' : r.status === 'running' ? 'waiting' : r.status);
        return <div key={t.id} className="orq-team-task">
          <button aria-expanded={selected === t.id} onClick={() => inspect(selected === t.id ? '' : t.id)}>
            <small>{t.dependsOn.length ? t.dependsOn.join(' + ') + ' → ' : ''}{t.id} · {status[state] ?? state}</small>
            <Identity agent={member}/>
            {t.parent && <span>Subtarea de {t.parent} · Nivel {t.depth}</span>}
            <span>{t.task}</span>
            {activity && <span className="orq-team-description">Intento {activity.attempt || 1} · {activity.tokens.toLocaleString('es')} tokens{activity.recent.length > 0 && ' · ' + activity.recent.at(-1)}</span>}
            {result?.supervisor && <small>Supervisor · {reviewState[result.supervisor.status]} · {result.supervisor.alerts.length} avisos</small>}
          </button>
          {selected === t.id && <>
            {member.description && <p>{member.description}</p>}
            {member.skills?.length ? <p>Skills · {member.skills.join(', ')}</p> : null}
            {member.mcp?.length ? <p>MCP · {member.mcp.join(', ')}</p> : null}
            {activity && activity.recent.length > 0 && <ol>{activity.recent.map((line,i) => <li key={i}>{line}</li>)}</ol>}
            {result?.summary && <p><b>Resultado</b><br/>{result.summary}</p>}
            {result?.supervisor && <ReviewPanel review={result.supervisor}/>}
            <p>{t.parent ? 'Delegada por ' + t.parent : 'Asignada por el coordinador'}</p>
            <details><summary>Antecedentes</summary><RecordList records={inheritedRecords(t, chat.rounds)}/></details>
            <RecordList records={records}/></>}
        </div>;
      })}
    </section>)}
  </aside>;
}

const reviewState = { unreviewed: 'Sin revisión de IA', reviewing: 'Revisión en curso', unavailable: 'Revisión incompleta', reviewed: 'Revisado' };
const levels: Record<string, string> = { info: 'Información', warning: 'Aviso', low: 'Leve', medium: 'Media', high: 'Grave' };

function ReviewPanel({ review }: { review: NonNullable<WorkRecord['supervisor']> }) {
  return <section className="orq-team-review" data-state={review.alerts.length ? 'warning' : review.status}>
    <strong>Supervisor · {reviewState[review.status]}</strong>
    {review.messages.map(m => <div key={m.seq}><p>{m.text}</p>
      {m.decisions.length > 0 && <p><b>Decisiones del agente</b><br/>{m.decisions.join('\n')}</p>}</div>)}
    {review.alerts.map(a => <div key={a.seq}>
      <b>{levels[a.level] ?? a.level}{a.confirmed === true ? ' · Confirmado' : a.confirmed === false ? ' · Sin confirmar' : ''}</b>
      <p>{a.detail}</p>
      {a.unverified && <p>Puntos sin verificar · {a.unverified}</p>}
      {a.evidence.length > 0 && <details><summary>Evidencia · {a.evidence.length}</summary><p>{a.evidence.join('\n')}</p></details>}
    </div>)}
  </section>;
}
