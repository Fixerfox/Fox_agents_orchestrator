import type { WorkRecord } from '@orquestador/core';

export const reviewState = { unreviewed: 'Sin revisión de IA', reviewing: 'Revisión en curso', unavailable: 'Revisión incompleta', reviewed: 'Revisado' };
const levels: Record<string, string> = { info: 'Información', warning: 'Aviso', low: 'Leve', medium: 'Media', high: 'Grave' };

// Las entregas compactas pueden omitir campos. La ficha solo interpreta lo que contiene el JSON guardado.
const objectValue = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const objectList = (value: unknown): Record<string, unknown>[] => Array.isArray(value) ? value.filter(objectValue) : [];
const displayValue = (value: unknown) => typeof value === 'string' ? value : JSON.stringify(value);
const fieldLabels = new Map(Object.entries({
  risks: 'Riesgos', pending: 'Comprobaciones pendientes', constraints: 'Restricciones', decisions: 'Decisiones', knowledge: 'Conocimiento', issues: 'Problemas',
  questions: 'Preguntas', requests: 'Solicitudes', suggestedTasks: 'Tareas sugeridas', summary: 'Resumen',
}));

export function Delivery({ json, names, sent }: { json: string; names: Map<string, string>; sent: boolean }) {
  let entries: Record<string, unknown>[] | undefined;
  try {
    const data: unknown = JSON.parse(json);
    if (Array.isArray(data) && data.every(objectValue)) entries = data;
  } catch { /* Incluso si está dañado, se puede inspeccionar el original. */ }
  const title = sent ? 'Datos recibidos' : 'Entrega prevista';
  return <section className="orq-records" aria-label={title}>
    <strong>{title}</strong>
    {!entries ? <p>No se pudo interpretar la entrega guardada.</p> : !entries.length ? <p>Sin registros de otros agentes.</p> : entries.map((record, i) => {
      const task = String(record.taskId ?? '');
      const source = names.get(task) ?? String(record.agentId ?? 'Origen sin identificar');
      const declared = objectValue(record.declared) ? record.declared : {};
      const supervisor = objectValue(record.supervisor) ? record.supervisor : {};
      const outputs = objectValue(declared.outputs) ? declared.outputs : {};
      return <div key={i} className="orq-team-review">
        <strong>{source}{task && ' · ' + task}</strong>
        {(record.truncated || supervisor.truncated || declared.truncated) === true && <p>Entrega recortada por el límite de contexto.</p>}
        {typeof record.summary === 'string' && record.summary && <p>{record.summary}</p>}
        {Object.entries(outputs).map(([field, value]) => <p key={field}><b>{field}</b> · {displayValue(value)}</p>)}
        {Object.entries(declared).filter(([field]) => fieldLabels.has(field)).map(([field, value]) =>
          <p key={field}><b>{fieldLabels.get(field)}</b> · {Array.isArray(value) ? value.map(displayValue).join(' · ') : displayValue(value)}</p>)}
        {typeof supervisor.status === 'string' && Object.hasOwn(reviewState, supervisor.status) &&
          <p>Supervisor · {reviewState[supervisor.status as keyof typeof reviewState]}</p>}
        {objectList(supervisor.messages).map((message, j) => <p key={j}><b>Supervisor</b> · {displayValue(message.text)}</p>)}
        {objectList(supervisor.alerts).map((alert, j) => <p key={j}><b>Aviso del supervisor</b>
          {alert.confirmed === true ? ' · Confirmado' : alert.confirmed === false ? ' · Sin confirmar' : ''} · {displayValue(alert.detail)}</p>)}
      </div>;
    })}
    <details><summary>Ver JSON exacto</summary><pre>{json}</pre></details>
  </section>;
}

export function ReviewPanel({ review }: { review: NonNullable<WorkRecord['supervisor']> }) {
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
