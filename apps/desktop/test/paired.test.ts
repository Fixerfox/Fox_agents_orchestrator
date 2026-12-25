import { expect, it } from 'vitest';
// @ts-expect-error Scripts de medición externos al motor.
import { pairs, totals } from '../../../scripts/paired.mjs';
// @ts-expect-error Scripts de medición externos al motor.
import { pairedSummary, quality, report } from '../../../scripts/paired-summary.mjs';

const usage = { planner: { inputTokens: 7, cachedTokens: 4, outputTokens: 2 },
  agents: { inputTokens: 8, cachedTokens: 3, outputTokens: 1 } };
type Pair = { id: string; iteration: number; modes: string[] };
const samples = () => (pairs() as Pair[]).flatMap(({id,iteration,modes}) => modes.map(mode => ({
  id, iteration, mode, hash: 'prompt', model: 'fixed', agents: [], usage, ...totals(usage),
  ms: 1000, rounds: 0, calls: 1, status: 'completed',
  grade: { final_correct: true, delegation_fidelity: 1, produced_steps: 3,
    G: { passed: 31, total: 44 }, direct: { passed: 28 }, derived: { passed: 2 } },
})));

it('[R207.1] contrasta modelo, entrada, parejas completas y uso con caché incluida', () => {
  expect(totals(usage)).toEqual({input:15, cache:7, output:3, gross:18, net:11});
  expect(() => totals({ solo: { inputTokens:1, cachedTokens:2 } })).toThrow();
  expect(() => pairedSummary(samples().slice(1))).toThrow();
  for (const key of ['hash','model','gross']) {
    const rows = samples();
    Object.assign(rows[0]!, { [key]:'distinto' });
    expect(() => pairedSummary(rows)).toThrow();
  }
});

it('[R207.2] separa fidelidad y número de pasos del acierto final', () => {
  const row = samples()[0]!;
  row.grade.delegation_fidelity = 0.333;
  row.grade.produced_steps = 1;
  expect(quality(row)).toEqual([1,1,0.333,1]);
});

it('[R207.3] [R207.4] puntúa el contenido sin atribuirse el proceso y separa el esquema', () => {
  const rows = pairedSummary(samples());
  expect(rows).toHaveLength(18);
  expect(quality(rows[2])).toEqual([31,44,28,2]);
  const text = report(rows);
  expect(text).toContain('93/132');
  expect(text).toContain('| schema | chat |');
  expect(text).toContain('| wfa | solo |');
});

it('[R207.5] mantiene aislado el segundo escenario y alterna el orden', () => {
  const plan = pairs(true) as Pair[];
  expect(plan.map(p => p.id)).toEqual(['move', 'move', 'move']);
  expect(plan.map(p => p.modes[0])).toEqual(['chat', 'solo', 'chat']);
  const rows = plan.flatMap(p => p.modes.map(mode => ({...samples()[0],id:p.id,iteration:p.iteration,mode})));
  const text = report(pairedSummary(rows));
  expect(text).toContain('| move | chat |');
  expect(text).not.toContain('| schema |');
});

it('[R207.6] muestra el desglose de cada pareja sin insertar el texto de las respuestas', async () => {
  // @ts-expect-error Generador externo al motor.
  const { html } = await import('../../../scripts/paired-html.mjs');
  const rows = samples();
  const content = html([...rows, ...rows.filter(r=>r.id==='wfa').map(r=>({...r,id:'move',text:'DATO_OCULTO'}))]);
  expect(content.match(/<summary>/g)).toHaveLength(4);
  expect(content).not.toContain('DATO_OCULTO');
  expect(content).toContain('Nueva + salida');
  expect(content).toContain('Coordinador');
  expect(content).toContain('Consumo de la serie');
});

it('[R213.2] compara la misma batería, separa modalidades y conserva los bloqueos', async () => {
  // @ts-expect-error Script de comparación externo al motor.
  const { compareSeries } = await import('../../../scripts/paired-delta.mjs');
  const rows = samples();
  const complete = [...rows,...rows.filter(r=>r.id==='wfa').map(r=>({...r,id:'move'}))];
  const changed = structuredClone(complete);
  changed[0]!.status = 'blocked';
  const page = compareSeries(complete,changed);
  expect(page).toContain('8/9');
  expect(page).toContain('9/9');
  expect(page).toContain('Diagnóstico');
  expect(() => compareSeries(complete,changed.slice(1))).toThrow();
  for (const row of changed) row.hash = 'otra entrada';
  expect(() => compareSeries(complete,changed)).toThrow(/Entrada distinta/);
});

it('[R213.3] distingue las intervenciones y no guarda el texto privado de preguntas', async () => {
  // @ts-expect-error Script de medición externo al motor.
  const { stopInfo } = await import('../../../scripts/paired.mjs');
  const chat = {status:'running',rounds:[{anticipated:true,records:[]}]};
  const stop = stopInfo({pending:[{kind:'unfinished',text:'privado'}]},chat);
  expect(stop).toEqual({status:'question',pending:['unfinished'],anticipated:1,contractErrors:[]});
  expect(stopInfo({},chat).status).toBe('timeout');
  expect(stopInfo({},{...chat,status:'completed'}).status).toBe('completed');
});
