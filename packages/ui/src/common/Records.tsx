import { useState } from 'react';
import { pathKey, recordsOf, type RunEvent, type WorkRecord } from '@orquestador/core';

export function RecordList({ records }: { records: WorkRecord[] }) {
  return <div className="orq-records">{records.map(r => <details key={r.id}>
    <summary><b>{r.kind}</b> {r.summary.slice(0, 120)}</summary>
    <pre>{JSON.stringify(r, null, 2)}</pre>
  </details>)}</div>;
}

export function RecordInspector({ events, taskKey }: { events: readonly RunEvent[]; taskKey: string }) {
  const [inspect, setInspect] = useState(false);
  return <details onToggle={e => setInspect(e.currentTarget.open)}>
    <summary>Registros de la tarea</summary>
    {inspect && <RecordList records={recordsOf(events).filter(r => pathKey(r.path, r.taskId) === taskKey)}/>}
  </details>;
}
