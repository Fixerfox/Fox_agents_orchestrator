import { useEffect, useState } from 'react';
import { normalMemoryText, recallLabels, type RecallIndex } from '@orquestador/core';
import type { StudioRequest } from '@orquestador/editor';
import type { StudioCall } from './StudioPanel';

export function RecallPanel({ call }: { call: StudioCall }) {
  const [index, setIndex] = useState<RecallIndex>();
  const [query, search] = useState('');
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let active = true;
    void call({ action: 'recall' }).then(view => {
      if (active) { setIndex(view?.recall); setBusy(false); }
    });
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
  const items = index.items.filter(i => normalMemoryText([recallLabels[i.kind], i.agentId, i.file, i.text, i.taskId].join(' ')).includes(normalMemoryText(query)));
  return <section className="orq-recall">
    <label><input type="checkbox" checked={index.enabled} disabled={busy}
      onChange={e => void change({ enabled: e.target.checked })}/> Recordar automáticamente</label>
    <p>{index.enabled ? 'Los próximos encargos podrán consultar recuerdos relacionados.' : 'En pausa. Los próximos encargos no leerán ni añadirán recuerdos.'} Las reglas aprobadas se gestionan en Proyecto.</p>
    <input type="search" aria-label="Buscar recuerdos" placeholder="Buscar por tema, archivo o agente" value={query} onChange={e => search(e.target.value)}/>
    <div><small>{items.length} de {index.items.length} recuerdos</small>
      {!!index.items.length && <button disabled={busy} className="orq-btn orq-btn--ghost orq-btn--small" onClick={() => {
        if (window.confirm('¿Borrar todos los recuerdos automáticos del proyecto? Se conservarán las conversaciones y ejecuciones.')) void change({ clear: true });
      }}>Vaciar memoria</button>}</div>
    {!items.length && <p>{index.items.length ? 'Sin coincidencias.' : 'Aquí aparecerán los recuerdos de los próximos encargos.'}</p>}
    {items.map(i => <article key={i.id}>
      <strong>{recallLabels[i.kind]}</strong>
      {i.kind === 'procedure' && <small>{i.origins?.length ?? 1} ejecuciones con el mismo control y archivos vigentes</small>}
      {i.stale && <small>Archivo cambiado o no disponible · excluido del contexto</small>}
      {!i.stale && i.version && <small>v{i.version} · {i.supersededBy ? 'Sustituida · ' + i.replacementReason : 'Vigente'}</small>}
      <small>{i.agentId ?? (i.kind === 'conversation' ? 'Coordinación' : 'Proyecto')} · {new Date(i.at).toLocaleDateString('es')}</small>
      {i.file && <code>{i.file}</code>}
      <p>{i.text}</p>
      {i.facts?.pending?.map(s => <p key={s}>Pendiente · {s}</p>)}
      {i.facts?.risks?.map(s => <p key={s}>Riesgo · {s}</p>)}
      {i.facts?.review?.map(s => <small key={s}>Supervisión · {s}</small>)}
      <small>{i.taskId ? 'Tarea ' + i.taskId + ' · ' : ''}{i.source}</small>
      <button disabled={busy} className="orq-btn orq-btn--ghost orq-btn--small" onClick={() => void change({ forget: i.id })}>Olvidar</button>
    </article>)}
  </section>;
}
