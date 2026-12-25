import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pairs, totals } from './paired.mjs';

export function quality(row) {
  const g = row.grade;
  if (row.id.startsWith('ob')) return [Number(g.final_correct), 1, g.delegation_fidelity, g.produced_steps];
  return [g.G.passed, g.G.total, g.direct.passed, g.derived.passed];
}

export function pairedSummary(rows) {
  const result = [];
  for (const { id, iteration, modes } of pairs(rows[0]?.id === 'move')) {
    const pair = modes.map(mode => {
      const row = rows.find(r => r.mode === mode && r.id === id && Number(r.iteration) === iteration);
      assert.ok(row, 'Falta ' + [id,iteration,mode].join(' '));
      const usage = totals(row.usage);
      assert.equal(row.gross,usage.gross);
      assert.equal(row.net,usage.net);
      assert.equal(row.cache,usage.cache);
      assert.ok(row.agents.every(([,model]) => model === row.model));
      return row;
    });
    assert.equal(pair[0].model,pair[1].model);
    assert.equal(pair[0].hash,pair[1].hash);
    result.push(...pair);
  }
  assert.equal(new Set(result.map(r => r.model)).size,1);
  return result;
}

const median = values => [...values].sort((a,b) => a-b)[Math.floor(values.length/2)];
export function report(rows) {
  const table = ['| Caso | Modo | s | Brutos | Caché | Nueva + salida | Llamadas | Tandas | Calidad | Detalle |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---|'];
  for (const r of rows) {
    const [passed,total,a,b] = quality(r);
    const cells = [r.id+' · '+r.iteration,r.mode,(r.ms/1000).toFixed(2),r.gross,r.cache,r.net,
      r.calls,r.rounds,passed+'/'+total,a+' · '+b];
    table.push('| '+cells.join(' | ')+' |');
  }
  const lines = ['# Resultados emparejados · '+rows[0].model,
    'Medianas independientes de tres muestras por condición. En OrchestrateBench la calidad indica acierto final y el detalle muestra fidelidad y pasos. En WorkflowArena la calidad indica controles G y el detalle muestra campos directos y derivados correctos. La columna de llamadas suma decisiones del coordinador y registros de uso de especialistas. La cifra bruta ya incluye la caché.'];
  for (const name of (rows[0].id === 'move' ? ['move'] : ['ob','wfa','schema'])) {
    const medians = [];
    for (const mode of ['solo','chat']) {
      const group = rows.filter(r => r.id.startsWith(name) && r.mode === mode);
      const scores = group.map(quality);
      const stats = ['ms','gross','cache','net','calls','rounds'].map(k => median(group.map(r => r[k])));
      const count = index => scores.reduce((sum,s) => sum + s[index],0);
      medians.push('| '+[name,mode,(stats[0]/1000).toFixed(2),...stats.slice(1),
        count(0)+'/'+count(1),group.filter(r=>r.status==='completed').length+'/3 cierres'].join(' | ')+' |');
    }
    lines.push([...table.slice(0,2), ...medians].join('\n'));
  }
  lines.push('## Muestras en orden de ejecución',table.join('\n'));
  return lines.join('\n\n')+'\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  const rows = [];
  for (const p of pairs(process.argv.includes('--relocation'))) for (const mode of p.modes)
    rows.push(JSON.parse(await readFile(join(dir,[p.id,p.iteration,mode].join('-')+'.json'),'utf8')));
  await writeFile(join(dir,'report.md'),report(pairedSummary(rows)));
}
