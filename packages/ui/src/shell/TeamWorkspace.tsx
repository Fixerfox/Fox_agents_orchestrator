import { createContext, useContext, useState, type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpLeft, Files, GitBranch, History, MessageSquare, Send } from 'lucide-react';
import type { PendingQuestion, TeamChat } from '@orquestador/core';
import type { ProjectApi, StudioRequest } from '@orquestador/editor';
import { Markdown } from '../common';
import { activeStage, stages, teamProgress, waitReason, type TaskProgress as Row } from './teamProgress';
import { TeamMap } from './TeamMap';
import { TeamFiles } from './TeamFiles';
import './team-workspace.css';

const MapContext = createContext<{rows: Row[]; open(id:string): void} | null>(null);
export const useTeamMap = () => useContext(MapContext)!;
type Guide = (r: Extract<StudioRequest, { action: 'guide' }>) => Promise<boolean | undefined>;
interface Props {
  chat?: TeamChat;
  api?: ProjectApi;
  agents: { id: string; name: string }[];
  guide: Guide;
  busy: boolean;
  pending: boolean;
  questions?: PendingQuestion[];
  renderQuestion?: (question: PendingQuestion) => ReactNode;
  children: ReactNode;
}
const labels = { pending: 'Pendiente', sent: 'Incluida en la petición', unsent: 'Sin envío confirmado' };

export function TeamWorkspace({ chat, api, agents, guide, busy, pending, questions, renderQuestion, children }: Props) {
  const [tab, select] = useState('conversation');
  const [chosen, choose] = useState('');
  const [list, setList] = useState(false);
  const [drafts, draft] = useState<Record<string, string>>({});
  const [query, search] = useState('');
  if (!chat?.rounds.length) return <>{children}</>;
  const rows = teamProgress(chat,agents,questions);
  const names = new Map(rows.map(row => [row.task.id, row.name]));
  const open = (id: string) => { choose(id); select('map'); };
  const selected = rows.find(r=>r.task.id === chosen) ?? rows.find(r=>r.questions.length) ??
    rows.find(r=>activeStage(r.stage)) ?? rows.at(-1);
  const tabs = [
    ['conversation', pending ? 'Responder en el chat' : 'Conversación', MessageSquare],
    ['map', 'Mapa de agentes', GitBranch], ['files', 'Archivos', Files], ['history', 'Decisiones', History],
  ] as const;
  return <>
    <nav className="tw-tabs" aria-label="Vistas del chat">{tabs.map(([id,label,Icon]) =>
      <button key={id} type="button" aria-pressed={tab === id} onClick={() => {
        if (id === 'map' && selected) choose(selected.task.id);
        select(id);
      }}><Icon size={15}/>{label}</button>)}</nav>
    {tab === 'conversation' ? <MapContext.Provider value={{rows,open}}>{children}</MapContext.Provider> : <div className="tw-workspace">
      {tab === 'map' && selected && <div className="tw-map" data-list={list}>
        <TeamMap selected={selected} rows={rows} choose={choose} list={list} setList={setList}/>
        <TaskInfo key={selected.task.id} chat={chat} row={selected} open={open} guide={guide} busy={busy} renderQuestion={renderQuestion}
          text={drafts[selected.task.id] ?? ''} write={text => draft(d => ({ ...d, [selected.task.id]: text }))}/>
      </div>}
      {tab === 'files' && (api ? <TeamFiles chat={chat} api={api} names={names}/> : <p>Vista previa no disponible.</p>)}
      {tab === 'history' && <DecisionLog chat={chat} names={names} open={open} query={query} search={search}/>}
    </div>}
  </>;
}

function TaskInfo({ chat, row, open, guide, busy, text, write, renderQuestion }: {
  chat: TeamChat; row: Row; open(id: string): void; guide: Guide; busy: boolean; text: string; write(text: string): void;
  renderQuestion?: Props['renderQuestion'];
}) {
  const { task: t, round, name } = row;
  const activity = round.activity?.[t.id];
  const notes = round.guidance?.filter(n => n.taskId === t.id) ?? [];
  const result = row.result;
  const links = (incoming: boolean) => {
    const connected = incoming ? row.incoming : row.outgoing;
    return <div className="tw-links">{incoming ? <ArrowUpLeft size={16}/> : <ArrowDownRight size={16}/>}
      <strong>{incoming ? 'Depende de' : 'Da paso a'}</strong>
      {!connected.length && <small>{incoming ? 'Sin requisitos previos' : 'Sin sucesores'}</small>}
      {connected.map(link => {
        const {task,name} = incoming ? link.source : link.target;
        const {fields,relation,resource} = link;
        return <button key={task.id+relation} onClick={() => open(task.id)}>
          <span>{name} · {task.id} · {relation}{fields.length && relation !== 'Entrega' ? ' · ' + fields.map(f=>f.key).join(', ') : ''}</span>
          {resource !== undefined && <small>{resource && resource+' · '}{stages[link.source.stage]}</small>}
          {fields.map(f=><small key={f.key} data-delivery={f.state}>{[f.key,f.value,f.state].filter(v=>v!==undefined).join(' · ')}</small>)}
        </button>;
      })}</div>;
  };
  const canSend = !row.questions.length && ['running','paused'].includes(round.status) && round === chat.rounds.at(-1) && !!round.runId && ['running','paused'].includes(chat.status) &&
    ['working','tool'].includes(activity?.stage ?? '') && !round.closedTasks?.includes(t.id) && notes.length < 3;
  return <section className="tw-inspect" aria-label="Detalle de la tarea">
    <small>Tanda {row.number} · {t.id} · {stages[row.stage]} {t.profile?.model && ' · ' + (t.profile.model === 'simulated' ? 'Simulado' : t.profile.model)}</small>
    <h3>{name}</h3><p>{t.task}</p>
    {renderQuestion && row.questions.map(renderQuestion)}
    {waitReason(row) && <p className="tw-note">{row.stage==='blocked' ? 'Bloqueo' : 'En espera'} · {waitReason(row)}</p>}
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
    {result && <><h4>{result.kind === 'issue' ? 'Problema' : 'Resultado'}</h4><Markdown text={result.summary}/></>}
    {!!row.previous.length && <details><summary>Intentos anteriores</summary>
      {row.previous.map(r=><p key={r.id}>Intento {r.attempt} · {r.summary}</p>)}</details>}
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
