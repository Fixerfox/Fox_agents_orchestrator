import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pairs } from './paired.mjs';
import { pairedSummary,quality } from './paired-summary.mjs';

const key = r => [r.id,r.iteration,r.mode].join('-');
const sum = (rs,f) => rs.reduce((acc,r)=>acc+f(r),0);
const format = n => Number(n).toLocaleString('es-ES',{maximumFractionDigits:2});
const median = (rs,k) => rs.map(r=>r[k]).sort((a,b)=>a-b)[1];

export function compareSeries(before, after) {
  const validated = rows => {
    assert.equal(rows.length,24);
    const result = [false,true].flatMap(move=>pairedSummary(rows.filter(r=>(r.id==='move')===move)));
    assert.equal(new Set(result.map(r=>r.model)).size,1);
    return result;
  };
  const old = validated(before), current = validated(after);
  current.forEach((r,i)=>{
    const prior = old[i];
    assert.equal(key(r),key(prior));
    assert.equal(r.model,prior.model);
    assert.ok(r.hash && r.hash===prior.hash,'Entrada distinta en '+key(r));
    assert.equal(quality(r)[1],quality(prior)[1]);
  });
  const lines = ['# Comparativa de coordinación · SPEC-207 y SPEC-213','',
    'Cada fila recoge tres intentos. Tiempo, tokens, llamadas y tandas son medianas independientes. Aciertos y cierres se suman. La caché ya está incluida en los tokens brutos. El tiempo excluye abrir Electron y puntuar la entrega.',
    '', '[Detalle anterior](comparativa-207.html) · [Detalle actual](comparativa-213.html)',''];
  for (const [prefix,name] of [['ob','Descomposición'],['wfa','Incidencia'],['move','Mudanza'],['schema','Diagnóstico con esquema y contraste']]) {
    lines.push('## '+name,'','| Versión | Modo | s | Brutos | Caché | Nueva + salida | Llamadas | Tandas | Aciertos | Cierres |',
      '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|');
    for (const [label,rows] of [['207',old],['213',current]]) for (const mode of ['solo','chat']) {
      const rs = rows.filter(r=>r.id.startsWith(prefix) && r.mode===mode);
      const scores = rs.map(quality);
      const values = [label,mode==='solo'?'Codex solo':'Chat',format(median(rs,'ms')/1000),
        ...['gross','cache','net','calls','rounds'].map(k=>format(median(rs,k))),
        sum(scores,q=>q[0])+'/'+sum(scores,q=>q[1]),rs.filter(r=>r.status==='completed').length+'/3'];
      lines.push('| '+values.join(' | ')+' |');
    }
    lines.push('');
  }
  lines.push('## Totales sin el diagnóstico','','| Serie | Modo | s acumulados | Brutos | Caché | Nueva + salida | Llamadas | Tandas | Cierres |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const [label,rows] of [['207',old],['213',current]]) for (const mode of ['solo','chat']) {
    const rs = rows.filter(r=>r.id!=='schema' && r.mode===mode);
    lines.push('| '+[label,mode==='solo'?'Codex solo':'Chat',format(sum(rs,r=>r.ms)/1000),
      ...['gross','cache','net','calls','rounds'].map(k=>format(sum(rs,r=>r[k]))),
      rs.filter(r=>r.status==='completed').length+'/9'].join(' | ')+' |');
  }
  return lines.join('\n')+'\n';
}

async function load(dir,move) {
  const rows = [];
  for (const p of pairs(move)) for (const mode of p.modes) {
    const file = [p.id,p.iteration,mode].join('-')+'.json';
    rows.push(JSON.parse(await readFile(join(dir,file),'utf8')));
  }
  return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [a,b,c,d,output] = process.argv.slice(2);
  const old = [...await load(a,false),...await load(b,true)];
  const now = [...await load(c,false),...await load(d,true)];
  await writeFile(output,compareSeries(old,now));
}
