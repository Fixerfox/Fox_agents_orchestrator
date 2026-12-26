import { useState } from 'react';
import type { TeamChat } from '@orquestador/core';
import { DecisionUsage, validCounts } from './DecisionUsage';

type TeamUsage = NonNullable<TeamChat['usage']>;

const roles = { planner: 'Coordinación', agents: 'Agentes', supervisor: 'Supervisión', other: 'Otras consultas' };
const format = (n: number) => n.toLocaleString('es');

export function estimateUsage(counts: number[], prices: string[]) {
  if (counts.length !== 3 || prices.length !== 3 ||
      prices.some(p => !/^\d+(?:[.,]\d+)?$/.test(p.trim())) ||
      counts.some(n => !Number.isSafeInteger(n) || n < 0)) return;
  const cost = counts.reduce((sum, n, i) => sum + n * Number(prices[i]!.replace(',', '.')), 0) / 1e6;
  return Number.isFinite(cost) ? cost : undefined;
}

export function taskMetrics(rounds: TeamChat['rounds']) {
  let verified = 0;
  let retries = 0;
  for (const round of rounds) {
    for (const task of round.tasks) {
      const records = round.records.filter(r => r.taskId === task.id);
      if (round.status === 'succeeded' && round.verification?.status === 'met' &&
          records.some(r => r.kind === 'result' && r.status === 'succeeded')) verified++;
      for (const r of records) {
        if (r.kind !== 'usage' || r.data?.['source'] || !(task.retryOf || r.attempt > 1)) continue;
        const input = r.data?.['input'], output = r.data?.['output'];
        if (typeof input === 'number' && typeof output === 'number') retries += input + output;
      }
    }
  }
  return { verified, retries };
}

const dollars = (amount: number) => amount.toLocaleString('es', { maximumFractionDigits: 6 }) + ' USD';

/** La caché forma parte de la entrada. No deducir una tarifa ni completar datos ausentes. */
export function ChatUsage({ usage, tokens, rounds = [], completed, coordination }: {
  usage: TeamUsage; tokens: number; rounds?: TeamChat['rounds']; completed?: boolean; coordination?: TeamChat['coordination'];
}) {
  const { verified, retries } = taskMetrics(rounds);
  const rows = (Object.keys(roles) as (keyof TeamUsage)[]).flatMap(role => {
    const data = usage[role];
    return validCounts(data) ? [{ ...data, role }] : [];
  });
  const cached = rows.reduce((sum, r) => sum + r.cachedTokens, 0);
  const measured = rows.reduce((sum, r) => sum + r.inputTokens + r.outputTokens, 0);
  const output = rows.reduce((sum, r) => sum + r.outputTokens, 0);
  const [prices, setPrices] = useState(['', '', '']);
  const counts = [measured - output - cached, cached, output];
  const invalid = Object.values(usage).some(row => !validCounts(row));
  const estimate = !invalid && measured === tokens ? estimateUsage(counts, prices) : undefined;
  return <section className="orq-chat-usage" aria-label="Consumo del encargo">
    <strong>{format(tokens)} tokens</strong>
    <p><span>{format(measured - cached)} nuevos</span> · <span>{format(cached)} de caché</span>
      {measured < tokens && <> · <span>{format(tokens - measured)} sin desglose</span></>}</p>
    {invalid && <p>Hay mediciones de consumo no válidas. Se omiten del cálculo.</p>}
    <dl>{rows.map(r => <div key={r.role}>
      <dt>{roles[r.role]} <b>{format(r.inputTokens + r.outputTokens)}</b></dt>
      <dd>Entrada <b>{format(r.inputTokens)}</b></dd>
      <dd>De ella, leídos de caché <b>{format(r.cachedTokens)}</b></dd>
      <dd>Salida <b>{format(r.outputTokens)}</b></dd>
    </div>)}</dl>
    <small>El presupuesto suma la entrada completa y la salida. Los tokens nuevos incluyen la entrada sin caché y la salida.</small>
    <DecisionUsage stats={coordination} total={usage.planner}/>
    {retries > 0 && <p>Reintentos de agentes · {format(retries)} tokens ya incluidos</p>}
    <details>
      <summary>Simular coste con una tarifa común</summary>
      <p>USD por millón de tokens. Estimación para este desglose, sin cargos adicionales.</p>
      {['Entrada sin caché', 'Lectura de caché', 'Salida'].map((label, i) =>
        <label key={label}>{label} · {format(counts[i]!)}
          <input inputMode="decimal" value={prices[i]} onChange={e =>
            setPrices(prices.map((v, j) => i === j ? e.target.value : v))}/>
        </label>)}
      <p>{estimate === undefined ? 'Faltan tarifas válidas o datos de uso.' : 'Estimación · ' + dollars(estimate)}</p>
      {estimate !== undefined && rows.map(r => {
        const part = estimateUsage([r.inputTokens - r.cachedTokens, r.cachedTokens, r.outputTokens], prices);
        return part === undefined ? null : <p key={r.role}>{roles[r.role]} · {dollars(part)}</p>;
      })}
      {estimate !== undefined && completed && verified > 0 &&
        <p>Coste medio por tarea verificada · {dollars(estimate / verified)}</p>}
    </details>
  </section>;
}
