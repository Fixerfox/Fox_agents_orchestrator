import type { TeamChat } from '@orquestador/core';

type Coordination = NonNullable<TeamChat['coordination']>;
type Turn = NonNullable<Coordination['turns']>[number];
type Counts = NonNullable<TeamChat['usage']>['planner'];
const format = (n: number) => n.toLocaleString('es');
const count = (value: number) => Number.isSafeInteger(value) && value >= 0;

export function validCounts(row: Counts): row is NonNullable<Counts> {
  return !!row && count(row.inputTokens) && count(row.outputTokens) && count(row.cachedTokens) &&
    row.cachedTokens <= row.inputTokens && count(row.inputTokens + row.outputTokens);
}

function validTurn(turn: Turn) {
  return validCounts(turn) && count(turn.ms) && count(turn.systemChars) && count(turn.promptChars) &&
    typeof turn.resumed === 'boolean';
}

function matches(turns: Turn[], total: Counts, stats: Coordination) {
  if (!validCounts(total) || turns.length !== stats.decisions || !turns.every(validTurn)) return false;
  return turns.filter(t => t.resumed).length === stats.resumed &&
    turns.reduce((n, t) => n + t.inputTokens, 0) === total.inputTokens &&
    turns.reduce((n, t) => n + t.cachedTokens, 0) === total.cachedTokens &&
    turns.reduce((n, t) => n + t.outputTokens, 0) === total.outputTokens;
}

function Measurement({ turn, label }: { turn: Turn; label: string }) {
  if (!validTurn(turn)) return <p>{label} · Medición no válida</p>;
  const gross = turn.inputTokens + turn.outputTokens;
  const rows: [string, number][] = [
    ['Entrada total', turn.inputTokens],
    ['De ella, caché', turn.cachedTokens],
    ['Entrada nueva', turn.inputTokens - turn.cachedTokens],
    ['Salida', turn.outputTokens],
    ['Bruto', gross],
    ['Nueva + salida', gross - turn.cachedTokens],
  ];
  return <div className="orq-decision">
    <table>
      <caption>
        <strong>{label}</strong> · {format(turn.ms)} ms
        <span>{turn.resumed ? 'Hilo reanudado' : 'Sin reanudación confirmada'}</span>
      </caption>
      <thead><tr><th scope="col">Concepto</th><th scope="col">Tokens</th></tr></thead>
      <tbody>{rows.map(([name, value]) => <tr key={name}>
        <th scope="row">{name}</th><td>{format(value)}</td>
      </tr>)}</tbody>
    </table>
    <details>
      <summary>Tamaño de la solicitud</summary>
      <p>Instrucciones · {format(turn.systemChars)} unidades UTF-16</p>
      <p>Datos enviados · {format(turn.promptChars)} unidades UTF-16</p>
    </details>
  </div>;
}

function Comparison({ turns }: { turns: Turn[] }) {
  const values = turns.map(t => t.inputTokens + t.outputTokens);
  const max = values.reduce((peak, value) => Math.max(peak, value), 1);
  return <div className="orq-decision-chart" role="group" aria-label="Tokens brutos por decisión">
    <strong>Tokens brutos por decisión</strong>
    {values.map((value, i) => <div key={i}>
      <span>Decisión {i + 1}</span>
      <span className="orq-decision-track" aria-hidden="true"><i style={{ width: (100 * value / max) + '%' }}/></span>
      <b>{format(value)}</b>
    </div>)}
  </div>;
}

/** Cada encargo conserva su agregado. Una medición incompleta no permite reconstruir el orden de las consultas ausentes. */
export function DecisionUsage({ stats, total }: { stats?: Coordination; total: Counts }) {
  const turns = stats?.turns;
  if (!stats || !Array.isArray(turns) || !turns.length) return <p>Sin desglose por decisión</p>;
  const complete = matches(turns, total, stats);
  const title = turns.length === stats.decisions ? 'Decisión' : 'Medición';
  return <details className="orq-decision-usage">
    <summary>Decisiones de coordinación</summary>
    {!complete && <p className="orq-decision-warning" role="status">Desglose parcial · Se conserva el total informado.</p>}
    {complete && turns.length > 1 && <Comparison turns={turns}/>}
    <p>El bruto incluye entrada y salida. Descuenta la caché para obtener la entrada nueva más la salida. Estas cifras ya se cuentan en Coordinación.</p>
    <p>Reanudar el hilo y leer caché son independientes. El tiempo corresponde a cada consulta.</p>
    {turns.map((turn, i) => <Measurement key={i} turn={turn} label={title + ' ' + (i + 1)}/>)}
  </details>;
}
