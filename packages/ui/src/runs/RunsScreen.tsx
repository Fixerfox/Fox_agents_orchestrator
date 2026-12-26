import { useMemo, useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { historyRows, type RunAction, t, type HistoryRow } from '@orquestador/editor';
import type { InboxItem } from './useRunsIndex';
import { type RunsSection, type RunsScreenProps, type RunsNav } from './runsTypes';
import { useNow, useRunLabels } from './useRunData';
import { SECTIONS, crumbSection, diagramLabel } from './runFormat';
import { RunDetail } from './RunDetail';
import { LiveSection } from './LiveSection';
import { InboxSection } from './InboxSection';
import { HistorySection, type HistoryFilterState } from './HistorySection';

/** Ejecuciones: submenú con En directo, Necesitan tu respuesta e Historial, y la vista de una ejecución [R35.4–R35.12]. */
export function RunsScreen(p: RunsScreenProps) {
  const now = p.now ?? Date.now;
  const tickNow = useNow(p.index.runs.some((r) => r.status === 'running'), now);
  const rows = useMemo(() => historyRows(p.index.runs, p.index.diagramNames, tickNow), [p.index.runs, p.index.diagramNames, tickNow]);
  const active = rows.filter((r) => r.status === 'running');
  const [filter, setFilter] = useState<HistoryFilterState>({ group: 'all', diagramId: '', text: '' });
  // «Ver ejecuciones» desde Trabajos abre el historial de ese diagrama [R52.6].
  useEffect(() => {
    if (p.nav.section === 'history' && p.nav.diagramId) setFilter({ group: 'all', diagramId: p.nav.diagramId, text: '' });
  }, [p.nav.section, p.nav.diagramId]);
  const queue = p.index.queue ?? [];
  const counts: Record<RunsSection, number> = { live: active.length + queue.length, inbox: p.index.pending.length, history: rows.length };
  const unqueue = (id: string) => void p.api.unqueue(id).then(() => p.index.refresh());
  const { jobs, diagramId } = p.nav;
  const matches = (r: { diagramId: string }) => !diagramId || r.diagramId === diagramId;
  const pendingRuns = new Set(p.index.pending.map((q) => q.runId));
  const visibleRuns = jobs === 'queued' ? [] : jobs === 'running' ? active.filter((r) => matches(r) && !pendingRuns.has(r.runId)) : active;
  const visibleQueue = jobs === 'running' ? [] : jobs === 'queued' ? queue.filter(matches) : queue;
  const scope = new Set(active.filter(matches).map((r) => r.runId));
  const questions = jobs === 'needs' ? p.index.pending.filter((q) => scope.has(q.runId)) : p.index.pending;
  const scopeName = diagramId && (p.index.diagramNames[diagramId] ?? rows.find(matches)?.diagramName ?? queue.find(matches)?.diagramName ?? diagramId);
  const open = (runId: string) => p.onNav({ ...p.nav, runId });
  // Mantener el ámbito al volver desde el detalle. El menú lateral sigue abriendo la sección completa.
  const returnToList = (next: RunsNav) => p.onNav(jobs && !next.runId && next.section === p.nav.section
    ? { section: next.section, jobs, ...(diagramId ? { diagramId } : {}) } : next);
  const answer = (item: InboxItem, text: string) => {
    if (item.runId === p.main.runId) p.onAnswerMain(item.questionId, text);
    else void p.api.answerRun({ runId: item.runId, questionId: item.questionId, text }).then(() => p.index.refresh());
  };
  // «Que decida un agente», o dejarlo [R106.2]; cómo va llega por los eventos o al refrescar.
  const delegate = (item: Pick<InboxItem, 'runId' | 'questionId'>, cancel: boolean) =>
    void p.api.delegateRun({ runId: item.runId, questionId: item.questionId, ...(cancel ? { cancel } : {}) }).then(() => p.index.refresh());
  const control = (runId: string, action: RunAction) => {
    if (runId === p.main.runId) p.onControlMain(action);
    else void p.api.controlRun({ runId, action }).then(() => p.index.refresh());
  };
  const labelOf = useRunLabels(p.api, active);
  const openRow = p.nav.runId ? rows.find((r) => r.runId === p.nav.runId) : undefined;

  return (
    <section className="orq-page orq-runs2" aria-label={t('runs.title')}>
      {p.subOpen ? (
        <nav className="orq-runs2__sub" aria-label={t('runs.sub')}>
          <div className="orq-runs2__subhead">
            <span>{t('runs.title')}</span>
            <button type="button" className="orq-iconbtn" aria-label={t('runs.sub.hide')} title={t('runs.sub.hide')} onClick={p.onToggleSub}>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
          </div>
          {SECTIONS.map((s) => {
            const on = p.nav.section === s.id && !(p.nav.runId && s.id === 'live' && active.some((r) => r.runId === p.nav.runId));
            return (
              <div key={s.id}>
                <button
                  type="button"
                  className={`orq-runs2__item${on ? ' is-on' : ''}`}
                  aria-current={on ? 'page' : undefined}
                  onClick={() => p.onNav({ section: s.id })}
                >
                  <s.icon size={15} aria-hidden="true" />
                  <span>{t(s.label)}</span>
                  <em className={s.id === 'inbox' && counts.inbox > 0 ? 'is-hot' : undefined}>{counts[s.id]}</em>
                </button>
                {s.id === 'live' &&
                  active.map((r) => (
                    <button
                      key={r.runId}
                      type="button"
                      className={`orq-runs2__child${p.nav.runId === r.runId ? ' is-on' : ''}`}
                      aria-current={p.nav.runId === r.runId ? 'page' : undefined}
                      aria-label={t('runs.open.run', { name: diagramLabel(r) })}
                      onClick={() => p.onNav({ section: 'live', runId: r.runId })}
                    >
                      <span className="orq-dot-status is-running" aria-hidden="true" />
                      <span className="orq-runs2__childtext">
                        <strong>{diagramLabel(r)}</strong>
                        <span>{r.input}</span>
                      </span>
                    </button>
                  ))}
              </div>
            );
          })}
        </nav>
      ) : (
        <div className="orq-runs2__subclosed">
          <button type="button" className="orq-iconbtn" aria-label={t('runs.sub.show')} title={t('runs.sub.show')} onClick={p.onToggleSub}>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      <div className="orq-runs2__main">
        <Crumbs nav={p.nav} row={openRow} onNav={returnToList} onJobs={p.onJobs} scopeName={scopeName} clear={() => p.onNav({ section: p.nav.section })} />
        {p.nav.runId ? (
          <RunDetail key={p.nav.runId} {...p} onNav={returnToList} runId={p.nav.runId} row={openRow} now={now} control={control} answer={answer} delegate={delegate} />
        ) : p.nav.section === 'live' ? (
          <LiveSection rows={visibleRuns} queue={visibleQueue} filtered={jobs === 'running' || jobs === 'queued'} onUnqueue={unqueue} main={p.main} labelOf={labelOf} control={control} open={open} />
        ) : p.nav.section === 'inbox' ? (
          <InboxSection key={JSON.stringify([jobs,diagramId])} fromJobs={jobs === 'needs'} items={questions} rows={rows} answer={answer} delegate={delegate} open={open} labelOf={labelOf} />
        ) : (
          <HistorySection rows={rows} filter={filter} setFilter={setFilter} names={p.index.diagramNames} open={open} comparison={{ api: p.api, runs: p.index.runs }} />
        )}
      </div>
    </section>
  );
}

function Crumbs({ nav, row, onNav, onJobs, scopeName, clear }: {
  nav: RunsNav; row: HistoryRow | undefined; onNav: RunsScreenProps['onNav']; onJobs: RunsScreenProps['onJobs'];
  scopeName: string | undefined; clear: () => void;
}) {
  const section = crumbSection(nav, row);
  const sec = SECTIONS.find((s) => s.id === section)!;
  return (
    <nav className="orq-runs2__crumbs" aria-label={t('runs.crumbs')}>
      {nav.jobs && onJobs && <><button type="button" onClick={onJobs}>{t('jobs.back')}</button><span aria-hidden="true">/</span></>}
      <button type="button" onClick={() => onNav({ section: 'history' })}>
        {t('runs.title')}
      </button>
      <span aria-hidden="true">/</span>
      <button type="button" aria-current={nav.runId ? undefined : 'page'} onClick={() => onNav({ section })}>
        {t(sec.label)}
      </button>
      {nav.jobs && nav.jobs !== 'history' && (scopeName || nav.jobs !== 'needs') && !nav.runId && (
        <button type="button" className="orq-jobs-scope" onClick={clear}>
          {t(`jobs.banner.${nav.jobs}`)}{scopeName && ' · ' + scopeName}
          <X size={14} aria-hidden="true" /><span>{t('jobs.clearFilter')}</span>
        </button>
      )}
      {nav.runId && (
        <>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{diagramLabel(row)}</span>
        </>
      )}
    </nav>
  );
}
