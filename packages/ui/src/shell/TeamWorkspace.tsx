import { useState, type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpLeft, Bot, CheckCircle2, CircleAlert, Clock3, Files, GitBranch, History, MessageSquare, Send } from 'lucide-react';
import type { TeamChat, TeamTask, TeamRound } from '@orquestador/core';
import type { ProjectApi, StudioRequest } from '@orquestador/editor';
import { AgentAvatar, Markdown } from '../common';
import { TeamFiles } from './TeamFiles';
import './team-workspace.css';

type Row = { task: TeamTask; round: TeamRound; number: number; name: string };
type Guide = (r: Extract<StudioRequest, { action: 'guide' }>) => Promise<boolean | undefined>;
interface Props {
  chat?: TeamChat;
  api?: ProjectApi;
  agents: { id: string; name: string }[];
  guide: Guide;
  busy: boolean;
  pending: boolean;
  children: ReactNode;
}
const stages: Record<string, string> = {
  approval: 'Por aprobar', working: 'Trabajando', tool: 'Usando herramienta', checking: 'Comprobando',
  reviewing: 'En revisión', question: 'Espera respuesta', waiting: 'En espera', running: 'En cola',
  paused: 'En pausa', cancelled: 'Cancelada', succeeded: 'Completada', failed: 'Fallida', interrupted: 'Interrumpida',
  skipped: 'Omitida', unmet: 'Rechazada',
};
const labels = { pending: 'Pendiente', sent: 'Incluida en la petición', unsent: 'Sin envío confirmado' };
function stageOf({ task, round }: Row, chat: TeamChat) {
  const phase = round.activity?.[task.id]?.stage;
  if (round.status === 'running' && chat.status === 'paused' && phase !== 'succeeded') return 'paused';
  if (round.verification?.status === 'unmet' && round.status === 'succeeded') return 'unmet';
  if (['failed','interrupted','cancelled'].includes(round.status) && phase !== 'succeeded') return round.status;
  return phase ?? round.status;
}

export function TeamWorkspace({ chat, api, agents, guide, busy, pending, children }: Props) {
  const [tab, select] = useState('conversation');
  const [chosen, choose] = useState('');
  const [drafts, draft] = useState<Record<string, string>>({});
  const [query, search] = useState('');
  if (!chat?.rounds.length) return <>{children}</>;
  const rows = chat.rounds.flatMap((round, i) => round.tasks.map(task => ({
    task, round, number: i + 1, name: task.temporary?.name ?? task.profile?.name ?? agents.find(a => a.id === task.agentId)?.name ?? task.agentId,
  })));
  const byId = new Map(rows.map(row => [row.task.id, row]));
  const names = new Map(rows.map(row => [row.task.id, row.name]));
  const open = (id: string) => { choose(id); select('map'); };
  const selected = byId.get(chosen) ?? rows.find(r => ['working','tool','question','reviewing'].includes(stageOf(r, chat))) ?? rows.at(-1);
  const tabs = [
    ['conversation', pending ? 'Responder en el chat' : 'Conversación', MessageSquare],
    ['map', 'Mapa de agentes', GitBranch], ['files', 'Archivos', Files], ['history', 'Decisiones', History],
  ] as const;
  const branch = (parent: string | undefined, depth: number): ReactNode => {
    const level = rows.filter(({ task: t }) => (t.parent && byId.has(t.parent) ? t.parent : undefined) === parent);
    if (!level.length || depth > 6) return null;
    return <ul>{level.map(row => {
      const t = row.task;
      const phase = stageOf(row, chat);
      const activity = row.round.activity?.[t.id];
      const Icon = phase === 'succeeded' ? CheckCircle2 : ['failed','unmet','cancelled','interrupted'].includes(phase) ? CircleAlert : Clock3;
      return <li key={t.id}>
        <button type="button" aria-pressed={selected === row} onClick={() => choose(t.id)}>
          <AgentAvatar name={row.name} icon={t.profile?.icon} tone={t.profile?.tone}/>
          <span><b>{row.name}</b> <small>{t.id} · Tanda {row.number}</small>
            <span className="tw-phase" data-phase={phase}><Icon size={13}/>{stages[phase] ?? phase}</span>
            <small className="tw-ellipsis">{activity?.recent.at(-1) || t.task}</small>
          </span>
        </button>
        {branch(t.id, depth + 1)}
      </li>;
    })}</ul>;
  };
  return <>
    <nav className="tw-tabs" aria-label="Vistas del chat">{tabs.map(([id,label,Icon]) =>
      <button key={id} type="button" aria-pressed={tab === id} onClick={() => select(id)}><Icon size={15}/>{label}</button>)}</nav>
    {tab === 'conversation' ? children : <div className="tw-workspace">
      {tab === 'map' && selected && <div className="tw-map">
        <section className="tw-tree" aria-label="Árbol de delegación">
          <div className="tw-root"><Bot size={19}/><strong>Orquestador</strong><small>{rows.length} tareas</small></div>
          {branch(undefined, 0)}
        </section>
        <TaskInfo chat={chat} row={selected} rows={rows} open={open} guide={guide} busy={busy}
          text={drafts[selected.task.id] ?? ''} write={text => draft(d => ({ ...d, [selected.task.id]: text }))}/>
      </div>}
      {tab === 'files' && (api ? <TeamFiles chat={chat} api={api} names={names}/> : <p>Vista previa no disponible.</p>)}
      {tab === 'history' && <DecisionLog chat={chat} names={names} open={open} query={query} search={search}/>}
    </div>}
  </>;
}

function TaskInfo({ chat, row, rows, open, guide, busy, text, write }: {
  chat: TeamChat; row: Row; rows: Row[]; open(id: string): void; guide: Guide; busy: boolean; text: string; write(text: string): void;
}) {
  const { task: t, round, name } = row;
  const activity = round.activity?.[t.id];
  const notes = round.guidance?.filter(n => n.taskId === t.id) ?? [];
  const result = round.records.find(r => r.taskId === t.id && (r.kind === 'result' || r.kind === 'issue'));
  const links = (incoming: boolean) => {
    const connected = rows.filter(({ task }) => incoming
      ? t.dependsOn.includes(task.id) || t.retryOf === task.id : task.dependsOn.includes(t.id) || task.retryOf === t.id);
    return <div className="tw-links">{incoming ? <ArrowUpLeft size={16}/> : <ArrowDownRight size={16}/>}
      <strong>{incoming ? 'Depende de' : 'Da paso a'}</strong>
      {!connected.length && <small>{incoming ? 'Sin requisitos previos' : 'Sin sucesores'}</small>}
      {connected.map(({ task, name }) => {
        const [from, to] = incoming ? [task, t] : [t, task];
        const fields = to.inputs?.find(i => i.taskId === from.id)?.outputs;
        const relation = to.reviewOf === from.id ? 'Revisión' : to.retryOf === from.id ? 'Sustitución' : to.parent === from.id ? 'Delegación' : 'Entrega';
        return <button key={task.id} onClick={() => open(task.id)}>{name} · {task.id} · {relation}{fields && ' · ' + fields.join(', ')}</button>;
      })}</div>;
  };
  const canSend = ['running','paused'].includes(round.status) && round === chat.rounds.at(-1) && !!round.runId && ['running','paused'].includes(chat.status) &&
    ['working','tool'].includes(activity?.stage ?? '') && !round.closedTasks?.includes(t.id) && notes.length < 3;
  return <section className="tw-inspect" aria-label="Detalle de la tarea">
    <small>Tanda {row.number} · {t.id} · {stages[stageOf(row, chat)]} {t.profile?.model && ' · ' + (t.profile.model === 'simulated' ? 'Simulado' : t.profile.model)}</small>
    <h3>{name}</h3><p>{t.task}</p>
    {t.rationale && <p className="tw-muted">{t.rationale}</p>}
    {links(true)}{links(false)}
    {activity && <div className="tw-activity"><strong>Actividad · {activity.tokens.toLocaleString('es')} tokens</strong>
      {activity.recent.map((line, i) => <p key={i}>{line}</p>)}</div>}
    {notes.map(n => <p className="tw-note" key={n.id}><b>{labels[n.status]}</b> · {n.text}</p>)}
    {canSend && <form className="tw-guide" onSubmit={async e => {
      e.preventDefault();
      if (!text.trim() || busy) return;
      if (await guide({ action: 'guide', chatId: chat.id, runId: round.runId!, taskId: t.id, text })) write('');
    }}>
      <label>Indicación para {name}<textarea value={text} disabled={busy} onChange={e => write(e.target.value)} maxLength={1500} placeholder="Ajusta esta tarea…"/></label>
      <small>Se enviará al terminar el turno actual, antes de la revisión. Puede consumir tokens adicionales.</small>
      <button className="orq-btn orq-btn--primary" disabled={busy || !text.trim()}><Send size={14}/>Enviar a {name}</button>
    </form>}
    {result && <><h4>Resultado</h4><Markdown text={result.summary}/></>}
    {result?.supervisor?.messages.map(m => <p key={m.seq}><strong>Supervisor</strong> · {m.text}</p>)}
    {round.reason && <p>{round.reason}</p>}
  </section>;
}

function DecisionLog({ chat, names, open, query, search }: {
  chat: TeamChat; names: Map<string, string>; open(id: string): void; query: string; search(text: string): void;
}) {
  const entries = chat.rounds.flatMap((round, i) => {
    const list: { tag: string; text: string; task?: string; seq: number }[] = [];
    const add = (tag: string, text: string | undefined, task?: string, seq = 0) => {
      if (text) list.push({ tag, text, task, seq });
    };
    add('Orquestador', chat.messages.find(m => m.round === i)?.text);
    for (const t of round.tasks) add('Asignación', t.rationale ?? t.task, t.id);
    for (const n of round.guidance ?? []) add(labels[n.status], n.text, n.taskId, n.seq);
    for (const r of round.records) {
      if (r.kind === 'result') {
        const decisions = r.declared?.['decisions'];
        if (Array.isArray(decisions)) for (const d of decisions) if (typeof d === 'string') add('Decisión', d, r.taskId, r.seq);
        add('Resultado', r.summary, r.taskId, r.seq);
        for (const a of r.supervisor?.alerts ?? []) add('Aviso', a.detail, r.taskId, a.seq);
        for (const m of r.supervisor?.messages ?? []) for (const d of m.decisions) add('Decisión observada', d, r.taskId, m.seq);
      } else if (['decision','review','issue'].includes(r.kind)) add(r.kind === 'decision' ? 'Respuesta' : r.kind === 'review' ? 'Supervisor' : 'Problema', r.summary, r.taskId, r.seq);
    }
    const v = round.verification;
    if (v) add(v.by === 'planner' ? 'Coordinador' : 'Verificación', [v.status === 'met' ? (v.by === 'planner' ? 'Aceptada' : 'Cumplida') : v.status === 'unmet' ? 'Rechazada' : 'Sin verificar', v.detail, v.forPerson].filter(Boolean).join(' · '), undefined, Number.MAX_SAFE_INTEGER);
    return list.sort((a,b) => a.seq - b.seq).map(e => ({ ...e, number: i + 1, name: e.task ? names.get(e.task) : '' }));
  }).filter(e => [e.name,e.tag,e.text,e.task].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="tw-history"><input type="search" value={query} onChange={e => search(e.target.value)} aria-label="Buscar decisiones" placeholder="Buscar por agente, decisión o resultado"/>
    {!entries.length && <p>Sin coincidencias.</p>}
    {entries.map((e,i) => <article key={i}><small>Tanda {e.number} · {e.tag}</small>
      {e.task && <button onClick={() => open(e.task!)}>{e.name} · {e.task}</button>}<p>{e.text}</p></article>)}
  </section>;
}
