import { contextPerTurn, type RunMetrics, type Totals } from '@orquestador/core';
import { t } from './i18n';

const csvCell = (v: string | number): string => {
  const s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(4)) : v;
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** La tabla por agente de «Rendimiento» en CSV, para abrirla en una hoja de cálculo [R77.18]. */
export function metricsCsv(m: RunMetrics, name: (agentId: string) => string = (id) => id): string {
  // Con turnos, contexto por turno, lo escrito en caché y las continuaciones [R109.2][R109.3].
  const head = ['agente', 'pasos', 'intentos', 'reintentos', 'trabajando_s', 'esperando_s', 'en_cola_s', 'tokens', 'turnos', 'contexto_por_turno', 'escrito_cache', 'continuados', 'de_cero', 'coste_usd'];
  const cells = (a: Totals) => [a.tokens, a.turns, contextPerTurn(a), a.cacheWriteTokens, a.continued, a.restarted];
  const rows = m.byAgent.map((a) => [name(a.agentId), a.steps, a.attempts, a.retries, Math.round(a.workMs / 1000), Math.round(a.waitMs / 1000), Math.round(a.queueMs / 1000), ...cells(a), a.costUsd]);
  const total = ['total', m.total.steps, m.total.attempts, m.total.retries, Math.round(m.total.workMs / 1000), Math.round(m.total.waitMs / 1000), Math.round(m.total.queueMs / 1000), ...cells(m.total), m.total.costUsd];
  const sup = ['supervisor', 0, 0, 0, 0, 0, 0, m.supervisor.tokens, 0, 0, 0, 0, 0, m.supervisor.costUsd];
  return `${[head, ...rows, total, sup].map((r) => r.map(csvCell).join(',')).join('\n')}\n`;
}

/** La línea de la caché y las sesiones: turnos, contexto medio, lo escrito y cuántos intentos continuaron [R109.2][R109.3]. */
export function cacheLine(total: Totals): string | undefined {
  if (total.turns === 0 && total.cacheWriteTokens === 0 && total.continued === 0 && total.restarted === 0) return undefined;
  const n = (v: number) => v.toLocaleString('es-ES');
  return t('metrics.cache', { turns: n(total.turns), context: n(contextPerTurn(total)), written: n(total.cacheWriteTokens), continued: total.continued, restarted: total.restarted });
}
