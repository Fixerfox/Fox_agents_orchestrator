import type { RecordedControl, RunComparison } from '@orquestador/core';
import type { RunSummary } from './api';

type Side = RunComparison['before'];

/** Un resumen antiguo trae ceros por defecto aunque el proveedor no comunicara uso [R226.2]. */
export function comparisonMetrics(run: RunSummary, side?: Side) {
  const { usage } = run;
  const recorded = usage.inputTokens > 0 || usage.outputTokens > 0;
  const input = recorded ? usage.inputTokens : side?.usage?.input ?? null;
  const output = recorded ? usage.outputTokens : side?.usage?.output ?? null;
  const reads = usage.cachedTokens ?? side?.usage?.cached ?? null;
  const cached = input !== null && reads !== null && reads >= 0 && reads <= input ? reads : null;
  const fresh = input !== null && cached !== null ? input - cached : null;
  const elapsed = Date.parse(run.finishedAt ?? '') - Date.parse(run.startedAt);
  return {
    seconds: Number.isFinite(elapsed) && elapsed >= 0 ? elapsed / 1000 : null,
    requests: side?.requests ?? null, turns: side?.turns ?? null, retries: run.retries ?? side?.retries ?? null,
    gross: input !== null && output !== null ? input + output : null,
    input, cached, fresh, output, uncached: fresh !== null && output !== null ? fresh + output : null,
  };
}

/** Emparejar por tipo y destino evita confundir dos pasos con el mismo control [R226.4]. */
export function comparisonControls(result: RunComparison) {
  const index = (xs: RecordedControl[]) => new Map(xs.map(c => [JSON.stringify([c.kind,c.step,c.id]),c]));
  const a = index(result.before.controls), b = index(result.after.controls);
  return [...new Set([...a.keys(), ...b.keys()])].map(key => {
    const before = a.get(key), after = b.get(key);
    const control = (before ?? after)!;
    return { key, control, before, after, lost: !!before?.ok && !after?.ok };
  }).sort((a,b) => Number(b.lost) - Number(a.lost));
}
