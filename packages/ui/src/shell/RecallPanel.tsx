import { useEffect, useState } from 'react';
import { ArrowUpRight, CircleCheck, CircleOff, History, MessagesSquare } from 'lucide-react';
import { isSafeId, normalMemoryText, recallLabels, type RecallIndex, type TeamChat } from '@orquestador/core';
import type { StudioRequest } from '@orquestador/editor';
import type { StudioCall } from './StudioPanel';

type Entry = RecallIndex['items'][number];
const filters = { all: 'Todos', active: 'Vigentes', replaced: 'Sustituidos', excluded: 'Excluidos' };
const labels = { active: 'Vigente', replaced: 'Sustituido', excluded: 'Excluido' };
function stateOf(item: Entry, enabled: boolean) {
  if (item.supersededBy) return 'replaced';
  return !enabled || item.stale ? 'excluded' : 'active';
}
interface Props {
  call: StudioCall;
  current?: TeamChat | null;
  locked: boolean;
  selecting: boolean;
  onRun(id: string): void;
  onChat(id: string): void;
}

function Origin({ item, current, locked, disabled, onChat, onRun }: Pick<Props, 'current' | 'locked' | 'onChat' | 'onRun'> & {
  item: Entry; disabled: boolean;
}) {
  const chat = item.kind === 'conversation' || item.kind === 'preference' ||
    (item.kind === 'decision' && !item.taskId && !item.agentId);
  const selected = chat && current?.id === item.source;
  const blocked = chat && locked && !selected;
  const extra = item.kind === 'procedure' ? item.origins?.filter(id => id !== item.source && isSafeId(id)) : undefined;
  return <>
    {isSafeId(item.source) ? <button className="orq-btn orq-btn--small" disabled={disabled || blocked}
      onClick={() => chat ? onChat(item.source) : onRun(item.source)}>
      {chat ? <MessagesSquare size={14}/> : <ArrowUpRight size={14}/>}
      {selected ? 'Volver a esta conversación' : chat ? 'Abrir conversación' : 'Abrir ejecución'}
    </button> : <small>Origen no disponible</small>}
    {blocked && <small>Termina el trabajo actual para cambiar de conversación.</small>}
    <details>
      <summary>Procedencia</summary>
      <small>{item.taskId ? 'Tarea ' + item.taskId + ' · ' : ''}{item.source}</small>
      {extra?.map(id => <button key={id} className="orq-btn orq-btn--small orq-btn--ghost" disabled={disabled}
        onClick={() => onRun(id)}>Ejecución · {id}</button>)}
    </details>
  </>;
}

export function RecallPanel({ call, current, locked, selecting, onRun, onChat }: Props) {
  const [index, setIndex] = useState<RecallIndex>();
  const [query, search] = useState('');
  const [filter, choose] = useState('all');
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let active = true;
    void call({ action: 'recall' }).then(view => {
      if (active) { setIndex(view?.recall); setBusy(false); }
    }, () => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [call]);
  async function change(update: Omit<Extract<StudioRequest, { action: 'recall' }>, 'action'>) {
    setBusy(true);
    try {
      const result = await call({ action: 'recall', ...update });
      if (result?.recall) setIndex(result.recall);
    } finally { setBusy(false); }
  }
  if (!index) return <p>{busy ? 'Leyendo recuerdos…' : 'No se pudo leer la memoria del proyecto.'}</p>;
  const term = normalMemoryText(query);
  const matches = index.items.filter(i => normalMemoryText([recallLabels[i.kind], i.agentId, i.file, i.text, i.taskId].join(' ')).includes(term));
  const items = matches.filter(i => filter === 'all' || stateOf(i, index.enabled) === filter);
  const used = current?.recallUsage;
  const coordinated = new Set(Array.isArray(used?.coordinator) ? used.coordinator : []);
  return <section className="orq-recall">
    <label><input type="checkbox" checked={index.enabled} disabled={busy}
      onChange={e => void change({ enabled: e.target.checked })}/> Recordar automáticamente</label>
    <p>{index.enabled ? 'Los próximos encargos podrán consultar recuerdos relacionados.' : 'En pausa. Los próximos encargos no leerán ni añadirán recuerdos.'} Las reglas aprobadas se gestionan en Proyecto.</p>
    <input autoFocus type="search" aria-label="Buscar recuerdos" placeholder="Buscar por tema, archivo o agente" value={query} onChange={e => search(e.target.value)}/>
    <label className="orq-recall-filter">Estado
      <select aria-label="Estado de los recuerdos" value={filter} onChange={e => choose(e.target.value)}>
        {Object.entries(filters).map(([id, label]) => <option key={id} value={id}>
          {label} · {id === 'all' ? matches.length : matches.filter(i => stateOf(i, index.enabled) === id).length}
        </option>)}
      </select>
    </label>
    <div><small aria-live="polite">{items.length} de {index.items.length} recuerdos</small>
      {!!index.items.length && <button disabled={busy} className="orq-btn orq-btn--ghost orq-btn--small" onClick={() => {
        if (window.confirm('¿Borrar todos los recuerdos automáticos del proyecto? Se conservarán las conversaciones y ejecuciones.')) void change({ clear: true });
      }}>Vaciar memoria</button>}</div>
    {!items.length && <p>{index.items.length ? 'Sin coincidencias.' : 'Aquí aparecerán los recuerdos de los próximos encargos.'}</p>}
    {items.map(i => {
      const state = stateOf(i, index.enabled);
      const Icon = state === 'active' ? CircleCheck : state === 'replaced' ? History : CircleOff;
      const reason = state === 'replaced' ? i.replacementReason || 'Hay una versión posterior' :
        state === 'excluded' ? (index.enabled ? 'Archivo cambiado o no disponible · excluido del contexto' : 'Memoria en pausa') : undefined;
      return <article key={i.id}>
        <div className="orq-recall-title">
          <strong>{recallLabels[i.kind]}</strong>
          <span data-state={state}><Icon size={13}/>{labels[state]}{i.version && ' · v' + i.version}</span>
        </div>
        <small>{i.agentId ?? (i.kind === 'conversation' ? 'Coordinación' : 'Proyecto')} · {new Date(i.at).toLocaleDateString('es')}</small>
        {i.file && <code>{i.file}</code>}
        <p>{i.text}</p>
        {reason && <small>{reason}</small>}
        {used?.local === i.id && <mark>Usado en la respuesta local de este encargo</mark>}
        {coordinated.has(i.id) && <mark>Incluido en el contexto de coordinación de este encargo</mark>}
        {i.kind === 'procedure' && <small>Control · {i.control} · Ejecuciones registradas · {i.origins?.length ?? 1}</small>}
        {i.facts?.pending?.map(s => <p key={s}>Pendiente · {s}</p>)}
        {i.facts?.risks?.map(s => <p key={s}>Riesgo · {s}</p>)}
        {i.facts?.review?.map(s => <small key={s}>Supervisión · {s}</small>)}
        <div className="orq-recall-actions">
          <Origin item={i} current={current} locked={locked} disabled={busy || selecting} onRun={onRun} onChat={onChat}/>
          <button disabled={busy || selecting} className="orq-btn orq-btn--ghost orq-btn--small" onClick={() => void change({ forget: i.id })}>Olvidar</button>
        </div>
      </article>;
    })}
  </section>;
}
