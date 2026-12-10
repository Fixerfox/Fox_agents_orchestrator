import { useId } from 'react';
import { Bot, Loader2 } from 'lucide-react';
import type { DelegateView } from '@orquestador/core';
import { t } from '@orquestador/editor';

/** «Que decida un agente», con cómo va y, si la devuelve, su opinión [R106.1][R106.2][R106.8][R106.10]. */
export function DelegateBar({ view, onDelegate }: { view: DelegateView; onDelegate: (cancel: boolean) => void }) {
  const hint = useId();
  return (
    <div className="orq-delegate">
      {/* Siempre montado: así el cambio de estado se anuncia [R106.17]. */}
      <div role="status" className="orq-delegate__state">
        {view.state === 'deciding' && (
          <p>
            <Loader2 size={14} className="orq-spin" aria-hidden="true" /> {t('delegate.deciding')}
          </p>
        )}
        {view.state === 'returned' && (
          <>
            <strong>{t(`delegate.back.${view.outcome ?? 'failed'}`)}</strong>
            {view.reason && <p>{view.reason}</p>}
            <Evidence items={view.evidence ?? []} />
          </>
        )}
      </div>
      {view.state === 'deciding' ? (
        <button type="button" className="orq-btn orq-btn--small" onClick={() => onDelegate(true)}>
          {t('delegate.cancel')}
        </button>
      ) : (
        <>
          <button type="button" className="orq-btn orq-btn--small" aria-disabled={view.spent} aria-describedby={hint} onClick={() => !view.spent && onDelegate(false)}>
            <Bot size={14} aria-hidden="true" /> {t(view.state === 'returned' && !view.spent ? 'delegate.again' : 'delegate.ask')}
          </button>
          <span id={hint} className="orq-hint">
            {t(view.spent ? 'delegate.spent' : 'delegate.ask.hint')}
          </span>
        </>
      )}
    </div>
  );
}

function Evidence({ items }: { items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <>
      <span className="orq-hint">{t('delegate.evidence')}</span>
      <ul>
        {items.map((e, i) => (
          <li key={i}>{e}</li>
        ))}
      </ul>
    </>
  );
}

/** Quién decidió, por qué y con qué pruebas, cuando no fue la persona [R106.11]. */
export function DecidedBy({ reason, evidence, accepted }: { reason: string; evidence: readonly string[]; accepted?: string | undefined }) {
  return (
    <div className="orq-delegate__by">
      <p>
        <Bot size={14} aria-hidden="true" /> <strong>{t('delegate.by')}</strong>
      </p>
      <p>{reason}
      </p>
      {accepted && <p>{t('delegate.accepted', { text: accepted })}</p>}
      <Evidence items={evidence} />
    </div>
  );
}
