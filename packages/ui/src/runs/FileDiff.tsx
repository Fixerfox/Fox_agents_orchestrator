import { useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, UnfoldVertical } from 'lucide-react';
import { lineDiff, t, type DiffLine } from '@orquestador/editor';

type Row = DiffLine & { line: number; index: number; block: number };
type Gap = { start: number; end: number };
const CONTEXT = 3;

/** Numerar antes de plegar para conservar las referencias de ambas versiones. */
export function diffBlocks(lines: DiffLine[]) {
  const gaps: Gap[] = [];
  const starts: number[] = [];
  let oldN = 0, newN = 0, same = 0, add = 0, del = 0;
  const gap = (end: number) => {
    const start = end - same;
    const from = start === 0 ? 0 : start + CONTEXT;
    const to = end === lines.length ? end : end - CONTEXT;
    if (to - from > 1) gaps.push({ start: from, end: to });
    same = 0;
  };
  const rows: Row[] = lines.map((l, index) => {
    if (l.kind === 'same') same++;
    else {
      if (l.kind === 'add') add++;
      else del++;
      if (index === 0 || same) starts.push(index);
      gap(index);
    }
    if (l.kind !== 'add') oldN++;
    if (l.kind !== 'del') newN++;
    return { ...l, line: l.kind === 'del' ? oldN : newN, index, block: l.kind === 'same' ? -1 : starts.length - 1 };
  });
  if (starts.length) gap(lines.length);
  return { rows, starts, gaps, add, del };
}

/** Reutiliza el límite de memoria de lineDiff. Los tramos comunes de los extremos no requieren tabla. */
export function compareFile(before: string, after: string) {
  const normalize = (s: string) => s.replace(/\r\n/g, '\n').replace(/\n$/, '');
  const a = normalize(before), b = normalize(after);
  const left = a ? a.split('\n') : [], right = b ? b.split('\n') : [];
  if (left.length * right.length <= 400_000) return lineDiff(a, b);
  let front = 0, back = 0;
  const size = Math.min(left.length, right.length);
  while (front < size && left[front] === right[front]) front++;
  while (back < size - front && left[left.length - 1 - back] === right[right.length - 1 - back]) back++;
  const middle = (lines: string[]) => lines.slice(front, lines.length - back);
  const oldLines = middle(left), newLines = middle(right);
  const same = (text: string): DiffLine => ({ kind: 'same', text });
  // Una línea vacía aislada equivale a texto vacío al unir. Conservarla como cambio explícito.
  const emptyLine = (lines: string[]) => lines.length === 1 && lines[0] === '';
  const changes = emptyLine(oldLines) || emptyLine(newLines)
    ? [...oldLines.map((text): DiffLine => ({ kind: 'del', text })), ...newLines.map((text): DiffLine => ({ kind: 'add', text }))]
    : lineDiff(oldLines.join('\n'), newLines.join('\n'));
  return [...left.slice(0, front).map(same), ...changes, ...left.slice(left.length - back).map(same)];
}

export function FileDiff({ before, after }: { before: string | undefined; after: string }) {
  const { rows, starts, gaps, add, del } = useMemo(() => diffBlocks(compareFile(before ?? '', after)), [before, after]);
  const list = useRef<HTMLOListElement>(null);
  const [visible, setVisible] = useState<number[]>([]);
  const [active, setActive] = useState(-1);
  const full = visible.length === gaps.length;
  const items = useMemo(() => {
    const result: (Row | Gap)[] = [];
    let start = 0;
    const open = new Set(visible);
    for (const gap of gaps) {
      if (open.has(gap.start)) continue;
      for (let i = start; i < gap.start; i++) result.push(rows[i]!);
      result.push(gap);
      start = gap.end;
    }
    for (let i = start; i < rows.length; i++) result.push(rows[i]!);
    return result;
  }, [rows, visible, gaps]);
  const move = (delta: number) => {
    const i = ((active < 0 && delta < 0 ? 0 : active) + delta + starts.length) % starts.length;
    setActive(i);
    list.current?.querySelector<HTMLElement>('[data-row="' + starts[i] + '"]')?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  };
  return <div className="orq-fview__diff">
    <div className="orq-file-nav">
      <span className="orq-hint orq-mono" role="status">
        {before === undefined ? t('fview.noCopy') : add + del === 0 ? t('fview.same') : t('fview.stats', { add, del })}
      </span>
      {before !== undefined && starts.length > 0 && <div role="group" aria-label={t('fview.navigate')}>
        <button type="button" className="orq-icon-btn" aria-label={t('fview.prev')} title={t('fview.prev')} onClick={() => move(-1)}><ChevronUp size={16}/></button>
        <span aria-live="polite">{active < 0 ? t(starts.length === 1 ? 'fview.blocks.one' : 'fview.blocks', { count: starts.length }) : t('fview.block', { index: active + 1, count: starts.length })}</span>
        <button type="button" className="orq-icon-btn" aria-label={t('fview.next')} title={t('fview.next')} onClick={() => move(1)}><ChevronDown size={16}/></button>
      </div>}
      {!!gaps.length && <button type="button" className="orq-btn orq-btn--small" onClick={() => setVisible(full ? [] : gaps.map(g => g.start))}>
        {t(full ? 'fview.fold' : 'fview.unfold')}
      </button>}
    </div>
    <ol className="orq-diff" ref={list} aria-label={t('fview.changes')}>
      {items.map(item => 'start' in item ?
        <li key={'gap' + item.start} className="orq-file-gap">
          <button type="button" className="orq-btn orq-btn--small" onClick={() => setVisible(prev => [...prev, item.start])}>
            <UnfoldVertical size={14} aria-hidden="true"/>{t('fview.lines', { count: item.end - item.start })}
          </button>
        </li> :
        <li key={item.index} className={'is-' + item.kind} data-row={item.index} data-current={active >= 0 && item.block === active}>
          <span className="orq-diff__n">{item.line}</span>
          <span className="orq-diff__sign" aria-hidden="true">{item.kind === 'add' ? '+' : item.kind === 'del' ? '−' : ''}</span>
          <span className="orq-diff__text">{item.text}</span>
        </li>)}
    </ol>
  </div>;
}
