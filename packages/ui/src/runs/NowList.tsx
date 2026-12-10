import { useMemo } from 'react';
import { Radio } from 'lucide-react';
import type { RunEvent } from '@orquestador/core';
import { activeSteps, formatDuration, t, type LiveView, type MessageKey } from '@orquestador/editor';

/** «Ahora mismo»: los pasos que trabajan a cualquier nivel; pulsar uno lleva a él [R104.11]. */
export function NowList({ events, live, label, now, onGoTo }: { events: readonly RunEvent[]; live: LiveView; label: (id: string, path?: readonly string[]) => string; now: number; onGoTo: (key: string) => void }) {
  const steps = useMemo(() => activeSteps(events, live), [events, live]);
  if (steps.length === 0) return null;
  return (
    <details className="orq-now">
      <summary>
        <Radio size={13} aria-hidden="true" />
        {t('now.title')}
        <span className="orq-hint">{steps.length === 1 ? t('now.one') : t('now.count', { n: steps.length })}</span>
      </summary>
      <ul>
        {steps.map((s) => (
          <li key={s.key}>
            <button type="button" onClick={() => onGoTo(s.key)}>
              <span className="orq-now__name">
                {s.nodePath.map((id, i) => (
                  <span key={i} className="orq-hint">{`${label(id, s.nodePath.slice(0, i))} › `}</span>
                ))}
                <strong>{label(s.nodeId, s.nodePath)}</strong>
              </span>
              <span className={`orq-now__state is-${s.status}`}>{t(`node.status.${s.status}` as MessageKey)}</span>
              {s.tool && <span className="orq-mono orq-hint">{s.tool}</span>}
              {s.sinceTs && <span className="orq-mono orq-hint orq-now__time">{formatDuration(Math.max(0, (now - Date.parse(s.sinceTs)) / 1000))}</span>}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
