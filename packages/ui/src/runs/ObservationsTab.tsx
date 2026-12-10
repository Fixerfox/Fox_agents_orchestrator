import { useCallback, useEffect, useState } from 'react';
import { Copy, Eye, FileText, Save, Sparkles } from 'lucide-react';
import { FINDING_SEVERITIES, FINDING_STATES, FINDING_TYPES, findingMarkdown, type Finding, type FindingEvidence, type FindingSeverity, type FindingState, type FindingType, type RunEvent } from '@orquestador/core';
import { observerView, t, usageText, type ObservationsView, type ObserverView, type ProjectApi } from '@orquestador/editor';

/** Mientras falte la última revisión, se vuelve a mirar el documento: puede llegar sin que la ejecución siga abierta. */
const POLL_MS = 10_000;
/** Pasado esto desde el final, la última revisión ya no llega: la app se cerró antes. */
const LATE_MS = 10 * 60_000;

interface Props {
  api: ProjectApi;
  runId: string;
  events: readonly RunEvent[];
  label: (nodeId: string, path: readonly string[]) => string;
  /** Va al paso de una prueba. */
  onPick: (key: string) => void;
  onOpenFile?: ((path: string) => void) | undefined;
  /** Abre el asistente con el texto escrito, sin enviarlo [R105.17]. */
  onAsk?: ((text: string, title?: string) => void) | undefined;
}

/** «Observaciones»: lo que apuntó el Observador y lo que decide la persona [R105.16][R105.17]. */
export function ObservationsTab({ api, runId, events, label, onPick, onOpenFile, onAsk }: Props) {
  const view = observerView(events);
  const version = view?.version;
  const [doc, setDoc] = useState<ObservationsView | null>();
  const [error, setError] = useState<string>();
  const [type, setType] = useState<FindingType | ''>('');
  const [severity, setSeverity] = useState<FindingSeverity | ''>('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [message, setMessage] = useState<string>();

  const load = useCallback(async () => {
    const r = await api.runObservations(runId);
    if (r.ok) setDoc(r.value);
    else setError(r.error.message);
  }, [api, runId]);
  const end = [...events].reverse().find((e) => e.type === 'run.finished');
  const open = doc !== null && doc?.doc.finishedAt === undefined && (!end || Date.now() - Date.parse(end.ts) < LATE_MS);
  useEffect(() => {
    void load();
  }, [load, version]);
  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(id);
  }, [load, open]);

  const decide = async (id: string, change: { state?: FindingState; note?: string }) => {
    const r = await api.decideObservation({ runId, id, ...change });
    if (r.ok) setDoc(r.value);
    else setError(r.error.message);
  };
  const exportDoc = async (how: 'open' | 'copy') => {
    const r = await api.exportObservations({ runId, how });
    if (!r.ok) setError(r.error.message);
    else if (how === 'copy' && r.value) setMessage(t('obs.saved'));
  };

  if (doc === undefined) return <p className="orq-hint">{error ?? t('runs.loading')}</p>;
  if (doc === null) return <p className="orq-hint">{t('obs.none')}</p>;
  const all = doc.doc.findings;
  const shown = all.filter((f) => (type === '' || f.type === type) && (severity === '' || f.severity === severity));
  const chosen = shown.filter((f) => picked.has(f.id));
  const toCopy = chosen.length > 0 ? chosen : shown;
  const copy = (list: readonly Finding[]) => {
    void navigator.clipboard?.writeText(list.map((f) => findingMarkdown(f)).join('\n\n')).catch(() => undefined);
    setMessage(t('obs.copied', { n: list.length }));
  };

  return (
    <div className="orq-obs">
      <header className="orq-obs__head">
        <ObserverStatus view={view} ended={doc.doc.finishedAt !== undefined} />
        <div className="orq-obs__tools">
          <button type="button" className="orq-btn orq-btn--small" onClick={() => void exportDoc('open')}>
            <FileText size={14} aria-hidden="true" /> {t('obs.open')}
          </button>
          <button type="button" className="orq-btn orq-btn--small" onClick={() => void exportDoc('copy')}>
            <Save size={14} aria-hidden="true" /> {t('obs.save')}
          </button>
          {shown.length > 0 && (
            <button type="button" className="orq-btn orq-btn--small" onClick={() => copy(toCopy)}>
              <Copy size={14} aria-hidden="true" /> {t(chosen.length > 0 ? 'obs.copy.picked' : 'obs.copy.all', { n: toCopy.length })}
            </button>
          )}
        </div>
        <p className="orq-hint orq-mono">{doc.file}</p>
        <p role="status" className="orq-hint">
          {message}
        </p>
        {error && (
          <p className="orq-field__error" role="alert">
            {error}
          </p>
        )}
      </header>
      {all.length === 0 ? (
        <p className="orq-hint">{t(doc.doc.consults === 0 ? 'obs.empty.waiting' : 'obs.empty')}</p>
      ) : (
        <>
          <div className="orq-obs__filters">
            <label>
              {t('obs.filter.type')}{' '}
              <select value={type} onChange={(e) => setType(e.target.value as FindingType | '')}>
                <option value="">{t('obs.filter.all')}</option>
                {FINDING_TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(`obs.type.${x}`)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('obs.filter.severity')}{' '}
              <select value={severity} onChange={(e) => setSeverity(e.target.value as FindingSeverity | '')}>
                <option value="">{t('obs.filter.all')}</option>
                {FINDING_SEVERITIES.map((x) => (
                  <option key={x} value={x}>
                    {t(`obs.sev.${x}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {shown.length === 0 && <p className="orq-hint">{t('obs.filter.none')}</p>}
          <ul className="orq-obs__list">
            {shown.map((f) => (
              <FindingCard
                key={f.id}
                finding={f}
                label={label}
                checked={picked.has(f.id)}
                onCheck={(on) =>
                  setPicked((prev) => {
                    const next = new Set(prev);
                    if (on) next.add(f.id);
                    else next.delete(f.id);
                    return next;
                  })
                }
                onDecide={(change) => void decide(f.id, change)}
                onCopy={() => copy([f])}
                onPick={onPick}
                onOpenFile={onOpenFile}
                onPropose={onAsk && (f.type === 'diagram' || f.type === 'agent') ? () => onAsk(t('obs.propose.prompt', { diagram: doc.doc.diagramName, finding: findingMarkdown(f) }), t('obs.propose.title')) : undefined}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Consultas, gasto aparte y lo que no se pudo mirar [R105.19][R105.20]. */
function ObserverStatus({ view, ended }: { view: ObserverView | undefined; ended: boolean }) {
  if (!view) return null;
  return (
    <div>
      <p>
        <Eye size={14} aria-hidden="true" /> {t(ended ? 'obs.status.done' : 'obs.status.live', { n: view.consults, max: view.max })}
        {view.usage.outputTokens > 0 && <span className="orq-hint orq-mono"> · {usageText(view.usage)}</span>}
      </p>
      {view.usage.outputTokens > 0 && <p className="orq-hint">{t('obs.usage.apart')}</p>}
      {view.skipped && <p className="orq-hint">{t(`obs.skip.${view.skipped.reason}`, { detail: view.skipped.detail ?? '' })}</p>}
    </div>
  );
}

interface CardProps {
  finding: Finding;
  label: Props['label'];
  checked: boolean;
  onCheck: (on: boolean) => void;
  onDecide: (change: { state?: FindingState; note?: string }) => void;
  onCopy: () => void;
  onPick: (key: string) => void;
  onOpenFile?: ((path: string) => void) | undefined;
  onPropose?: (() => void) | undefined;
}

function FindingCard({ finding: f, label, checked, onCheck, onDecide, onCopy, onPick, onOpenFile, onPropose }: CardProps) {
  const [note, setNote] = useState(f.note ?? '');
  const part = (name: string, text: string | undefined) =>
    text ? (
      <div>
        <dt>{name}</dt>
        <dd>{text}</dd>
      </div>
    ) : null;
  return (
    <li className={`orq-obs__card is-${f.severity}${f.state === 'pending' ? '' : ' is-done'}`}>
      <div className="orq-obs__title">
        <input type="checkbox" checked={checked} aria-label={t('obs.pick', { title: f.title })} onChange={(e) => onCheck(e.target.checked)} />
        <h3>
          <span className="orq-mono">{f.id}</span> {f.title}
        </h3>
        <span className={`orq-obs__tag is-${f.severity}`}>{t(`obs.sev.${f.severity}`)}</span>
        <span className="orq-obs__tag">{t(`obs.type.${f.type}`)}</span>
        {!f.confirmed && (
          <span className="orq-obs__tag is-loose" title={t('obs.loose.hint')}>
            {t('obs.loose')}
          </span>
        )}
      </div>
      <dl>
        {part(t('obs.what'), f.what)}
        {part(t('obs.effect'), f.effect)}
        {part(t('obs.cause'), f.cause)}
        {part(t('obs.fix'), f.fix)}
        {part(t('obs.check'), f.check)}
      </dl>
      {f.before && <p className="orq-hint">{t('obs.before', { n: f.before.times, file: f.before.document })}</p>}
      {f.evidence.length > 0 && (
        <details>
          <summary>{t('obs.evidence', { n: f.evidence.length })}</summary>
          <EvidenceList items={f.evidence} label={label} onPick={onPick} onOpenFile={onOpenFile} />
        </details>
      )}
      <div className="orq-obs__acts">
        <label>
          {t('obs.state')}{' '}
          <select value={f.state} onChange={(e) => onDecide({ state: e.target.value as FindingState })}>
            {FINDING_STATES.map((s) => (
              <option key={s} value={s}>
                {t(`obs.state.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="orq-obs__note">
          {t('obs.note')} <input type="text" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (f.note ?? '') && onDecide({ note })} />
        </label>
        <button type="button" className="orq-btn orq-btn--small" onClick={onCopy}>
          <Copy size={14} aria-hidden="true" /> {t('obs.copy')}
        </button>
        {onPropose && (
          <button type="button" className="orq-btn orq-btn--small" onClick={onPropose}>
            <Sparkles size={14} aria-hidden="true" /> {t('obs.propose')}
          </button>
        )}
      </div>
    </li>
  );
}

/** Las pruebas: pulsar una lleva al paso o abre el archivo [R105.16]. */
export function EvidenceList({ items, label, onPick, onOpenFile }: { items: readonly FindingEvidence[]; label?: Props['label'] | undefined; onPick?: ((key: string) => void) | undefined; onOpenFile?: ((path: string) => void) | undefined }) {
  return (
    <ul className="orq-obs__evidence">
      {items.map((e, i) => {
        const path = e.step?.split('/') ?? [];
        const name = e.file ? `${e.file}${e.line ? `:${e.line}` : ''}` : e.step && label ? t('obs.ev.step', { step: label(path[path.length - 1]!, path.slice(0, -1)), seq: e.seq ?? 0 }) : t('obs.ev.event', { seq: e.seq ?? 0 });
        const go = e.file ? (onOpenFile && e.ok ? () => onOpenFile(e.file!) : undefined) : e.step && onPick ? () => onPick(e.step!) : undefined;
        return (
          <li key={i}>
            {go ? (
              <button type="button" className="orq-link" onClick={go}>
                {name}
              </button>
            ) : (
              <span className="orq-mono">{name}</span>
            )}
            {e.quote && <> <q>{e.quote}</q></>}
            {e.note && <span> — {e.note}</span>}
            {!e.ok && <span className="orq-hint"> ({t('obs.ev.unchecked')})</span>}
          </li>
        );
      })}
    </ul>
  );
}
