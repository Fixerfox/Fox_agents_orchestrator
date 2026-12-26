import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, CircleAlert, CircleCheck } from 'lucide-react';
import type { RecordedControl, RunComparison } from '@orquestador/core';
import { comparisonControls, comparisonMetrics, t, type ProjectApi, type RunSummary } from '@orquestador/editor';
import { statusLabel, when } from './runFormat';
import './comparison.css';

type Props = {
  api: ProjectApi;
  before: RunSummary;
  after: RunSummary;
  labels: [string,string];
  open: (id: string) => void;
  back: () => void;
};
type Side = RunComparison['before'];
const number = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3 });
const display = (n: number | null, seconds = false, change = false) => n === null ? t('compare.unknown') :
  (change && n > 0 ? '+' : '') + number.format(n) + (seconds ? ' s' : '');

function Summary({ run, name, side, report, open }: { run: RunSummary; name: string; side: 'A' | 'B'; report: Side | undefined; open: Props['open'] }) {
  return <article>
    <div className="orq-compare__line"><b>{t(side === 'A' ? 'compare.before' : 'compare.after')}</b>
      <button type="button" className="orq-btn orq-btn--small" onClick={() => open(run.runId)}>
        {t('compare.detail',{ side })}<ArrowUpRight size={14} aria-hidden="true"/>
      </button>
    </div>
    <h2>{name}</h2>
    <span className="orq-hint">{when(run.startedAt)} · {statusLabel(run.status)}</span>
    <p>{run.order || t('compare.noInput')}</p>
    <span className="orq-hint">{t('compare.models')} · {report?.models.join(', ') || t('compare.unknown')}</span>
    {run.accepted && <strong>{t('compare.accepted')}</strong>}
    {report?.human && <strong>{t('compare.human')}</strong>}
    {!!report?.skipped && <strong>{t('compare.skipped',{ n: report.skipped })}</strong>}
  </article>;
}

function Measures({ before, after, data }: { before: RunSummary; after: RunSummary; data: RunComparison | null | undefined }) {
  const a = comparisonMetrics(before, data?.before), b = comparisonMetrics(after, data?.after);
  return <section>
    <h2>{t('compare.measures')}</h2>
    <div className="orq-compare__table"><table aria-label={t('compare.measures')}>
      <thead><tr><th scope="col">{t('compare.indicator')}</th><th scope="col">A</th><th scope="col">B</th><th scope="col">{t('compare.delta')}</th></tr></thead>
      <tbody>{(Object.keys(a) as (keyof typeof a)[]).map(key => {
        const x = a[key], y = b[key];
        const diff = x === null || y === null ? null : y - x;
        const seconds = key === 'seconds';
        return <tr key={key} className={key === 'gross' || key === 'uncached' ? 'is-total' : ''}>
          <th scope="row">{t(`compare.${key}`)}</th>
          <td>{display(x,seconds)}</td><td>{display(y,seconds)}</td><td>{display(diff,seconds,true)}</td>
        </tr>;
      })}</tbody>
    </table></div>
    <p className="orq-hint">{t('compare.hint')}</p>
  </section>;
}

function Result({ check }: { check: RecordedControl | undefined }) {
  if (!check) return <span className="orq-hint">{t('compare.unproven')}</span>;
  const Icon = check.ok ? CircleCheck : CircleAlert;
  return <><span className={check.ok ? 'is-passed' : 'is-failed'}><Icon size={14} aria-hidden="true"/> {t(check.ok ? 'compare.pass' : 'compare.fail')}</span>
    {check.failures > 0 && <small>{t('compare.attempts', { n: check.failures })}</small>}</>;
}

function Controls({ data }: { data: RunComparison }) {
  const checks = comparisonControls(data);
  const lost = checks.filter(c => c.lost).length;
  return <section>
    <h2>{t('compare.controls')}</h2>
    {!checks.length ? <p className="orq-hint">{t('compare.none')}</p> : <>
      {lost > 0 && <p className="orq-compare__warn"><CircleAlert size={16} aria-hidden="true" />{t(lost === 1 ? 'compare.lostOne' : 'compare.lost', { n: lost })}</p>}
      <div className="orq-compare__table"><table aria-label={t('compare.controls')}>
        <thead><tr><th scope="col">{t('compare.control')}</th><th scope="col">A</th><th scope="col">B</th></tr></thead>
        <tbody>{checks.map(({ key, control, before, after, lost }) => (
          <tr key={key} className={lost ? 'is-lost' : ''}>
            <th scope="row">{[t(`compare.${control.kind}`),control.id,control.step].filter(Boolean).join(' · ')}</th>
            <td><Result check={before}/></td><td><Result check={after}/></td>
          </tr>
        ))}</tbody>
      </table></div>
      <p className="orq-hint">{t('compare.latest')}</p>
    </>}
  </section>;
}

export function ComparisonPanel({ api, before, after, labels, open, back }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [data, setData] = useState<RunComparison | null>();
  const a = before.runId, b = after.runId;
  useEffect(() => {
    let active = true;
    heading.current?.focus();
    void api.compareRuns({ before: a, after: b }).then(r => {
      if (active) setData(r.ok ? r.value : null);
    }).catch(() => { if (active) setData(null); });
    return () => { active = false; };
  }, [a,b,api]);
  const conditions = data && {
    diagram: before.diagramId === after.diagramId ? 'same' : 'different',
    flow: data.flow, models: data.models,
    order: data.input === 'unknown' && before.order && after.order && before.order !== after.order ? 'different' : data.input,
  } as const;
  return <div className="orq-runs2__page orq-compare">
    <header className="orq-runs2__head">
      <button type="button" className="orq-btn orq-btn--small" onClick={back}><ArrowLeft size={15} aria-hidden="true"/>{t('compare.back')}</button>
      <h1 tabIndex={-1} ref={heading}>{t('compare.title')}</h1>
    </header>
    <div className="orq-compare__pair">
      <Summary run={before} side="A" name={labels[0]} report={data?.before} open={open}/>
      <Summary run={after} side="B" name={labels[1]} report={data?.after} open={open}/>
    </div>
    {data === undefined ? <p role="status">{t('compare.loading')}</p> : <>
      {!data ? <p role="alert">{t('compare.error')}</p> : (!data.before.logged || !data.after.logged) && <p role="status">{t('compare.partial')}</p>}
      {conditions && <div className="orq-compare__conditions" role="group" aria-label={t('compare.conditions')}>
        {(Object.keys(conditions) as (keyof typeof conditions)[]).map(key => <span key={key} className={conditions[key] === 'different' ? 'is-different' : ''}>
          {t(`compare.${key}`)} · <b>{t(`compare.${conditions[key]}`)}</b>
        </span>)}
      </div>}
      <div className="orq-compare__reports">
        <Measures before={before} after={after} data={data}/>
        {data && <Controls data={data}/>}
      </div>
    </>}
  </div>;
}
