import { useState } from 'react';
import { type HistoryRow, t } from '@orquestador/editor';
import type { InboxItem } from './useRunsIndex';
import type { RunLabeler } from './useRunData';
import { diagramLabel } from './runFormat';
import { QuestionCard } from './QuestionCard';

/** Necesitan tu respuesta: preguntas pendientes de todas las ejecuciones en curso [R35.6]. */
export function InboxSection({ items, rows, answer, delegate, open, labelOf, fromJobs }: { items: InboxItem[]; rows: HistoryRow[]; answer: (i: InboxItem, text: string) => void; delegate: (i: InboxItem, cancel: boolean) => void; open: (runId: string) => void; labelOf: RunLabeler; fromJobs?: boolean }) {
  // La llegada de nuevas preguntas no debe interrumpir una respuesta en curso.
  const [target] = useState(() => fromJobs && items.length === 1 ? items[0] : undefined);
  return (
    <div className="orq-runs2__page orq-runs2__page--narrow">
      <header className="orq-runs2__head">
        <h1>{t('runs.sec.inbox')}</h1>
        <span className="orq-hint">{t('runs.sec.inbox.hint')}</span>
      </header>
      {items.length === 0 ? (
        <p role="status" className="orq-runs2__empty">{t('runs.inbox.empty')}</p>
      ) : (
        items.map((q) => {
          const row = rows.find((r) => r.runId === q.runId);
          const from = labelOf(q.runId, q.nodeId, q.nodePath);
          return (
            <QuestionCard key={`${q.runId}:${q.questionId}`} item={q} from={from} autoOpen={target?.runId === q.runId && target.questionId === q.questionId}
              context={t('runs.inbox.in', { diagram: diagramLabel(row) }) + (fromJobs && items.length > 1 ? ' · ' + q.runId : '')}
              onAnswer={(text) => answer(q, text)} onDelegate={(cancel) => delegate(q, cancel)}>
              <button type="button" className="orq-btn orq-btn--small" onClick={() => open(q.runId)}>
                {t('runs.inbox.openRun')}
              </button>
            </QuestionCard>
          );
        })
      )}
    </div>
  );
}
