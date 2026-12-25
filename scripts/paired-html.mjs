import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pairs } from './paired.mjs';
import { pairedSummary, quality } from './paired-summary.mjs';

const names = {ob:'Descomposición aritmética',wfa:'Incidencia de servicio',move:'Mudanza de oficinas',schema:'Incidencia con esquema y revisión'};
const fmt = n => Number(n).toLocaleString('es-ES',{maximumFractionDigits:2});
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const median = values => [...values].sort((a,b) => a-b)[1];
const axes = [['Tiempo · s',r=>r.ms/1000],['Tokens brutos',r=>r.gross],['Caché',r=>r.cache],['Nueva + salida',r=>r.net],['Llamadas',r=>r.calls],['Tandas',r=>r.rounds]];
const states = {completed:'Completado',blocked:'Bloqueado',question:'Intervención',timeout:'Tiempo agotado',
  running:'Interrumpido',planning:'Interrumpido',approval:'Aprobación pendiente',cancelled:'Cancelado'};
const label = r => r.mode==='chat'?'Orquestador':'Codex solo';
const gross = role => role ? role.inputTokens + role.outputTokens : 0;
function section(name, rows) {
  const groups = ['solo','chat'].map(mode=>rows.filter(r=>r.mode===mode));
  const sum = (rs,index) => rs.reduce((acc,r)=>acc+quality(r)[index],0);
  const bars = groups.map(rs=>{
    const a=sum(rs,0),b=sum(rs,1);
    return '<div class="bar"><b>'+label(rs[0])+'</b><div><i style="width:'+100*a/b+'%"></i></div><strong>'+a+' / '+b+'</strong></div>';
  }).join('');
  const headers = axes.map(([k])=>'<th>'+k+'</th>').join('');
  const stats = groups.map(rs=>'<tr><th>'+label(rs[0])+'</th>'+axes.map(([,f])=>'<td>'+fmt(median(rs.map(f)))+'</td>').join('')+
    '<td>'+rs.filter(r=>r.status==='completed').length+'/3</td></tr>').join('');
  const samples = rows.map(r=>{
    const q=quality(r);
    return '<tr><th>'+Number(r.iteration)+' · '+label(r)+'</th>'+axes.map(([,f])=>'<td>'+fmt(f(r))+'</td>').join('')+
      '<td>'+q[0]+'/'+q[1]+'</td><td>'+fmt(q[2])+' · '+fmt(q[3])+'</td><td>'+esc(r.agents.map(([id])=>id).join(', ')||'—')+'</td><td>'+esc(states[r.status] ?? r.status)+'</td><td>'+fmt(gross(r.usage.planner))+'</td><td>'+fmt(gross(r.usage.agents))+'</td></tr>';
  }).join('');
  return '<section><small>'+(name==='ob'?'OrchestrateBench · EXP 4':name==='move'?'WorkflowArena · OPS-013':'WorkflowArena · OPS-015')+
    '</small><h2>'+names[name]+'</h2>'+bars+'<div class="scroll"><table><tr><th>Mediana</th>'+headers+'<th>Cierres</th></tr>'+stats+
    '</table></div><details><summary>Ver las seis ejecuciones</summary><div class="scroll"><table><tr><th>Pareja · modo</th>'+headers+
    '<th>Aciertos</th><th>'+(name==='ob'?'Fidelidad · pasos':'Directos · derivados')+'</th><th>Especialistas</th><th>Estado</th><th>Coordinador</th><th>Agentes</th></tr>'+
    samples+'</table></div></details></section>';
}

export function html(rows) {
  const overview = ['solo','chat'].map(mode=>{
    const group = rows.filter(r=>r.mode===mode);
    const total = field => group.reduce((v,r)=>v+r[field],0);
    return '<tr><th>'+label(group[0])+'</th><td>'+fmt(total('ms')/1000)+'</td><td>'+fmt(total('gross'))+
      '</td><td>'+fmt(total('cache'))+'</td><td>'+fmt(total('net'))+'</td><td>'+fmt(total('output'))+
      '</td><td>'+fmt(total('calls'))+'</td></tr>';
  }).join('');
  return `<!doctype html><html lang="es"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Orquestador · Pruebas emparejadas</title><style>
*{box-sizing:border-box}body{margin:auto;max-width:1100px;padding:4vw 3vw;background:#f2f6f7;color:#122c3e;font:16px/1.6 system-ui}
section{padding:clamp(16px,3vw,34px);background:white;margin:24px 0;border-radius:20px;border:1px solid #d5e0e5}
small{font:600 13px monospace;color:#08645b}h1,h2{line-height:1.15;letter-spacing:-.03em}h1{font-size:clamp(32px,5vw,55px)}h2{margin:8px 0 24px}
.scroll{overflow:auto}table{width:100%;border-collapse:collapse;font-size:14px;margin:20px 0}
th,td{text-align:right;white-space:nowrap;padding:11px;border-bottom:1px solid #dfe8ec}th:first-child{text-align:left}
tr:first-child{background:#edf4f6}.bar{display:grid;grid-template-columns:110px auto 86px;align-items:center;font-size:14px;gap:8px;margin:12px 0}
.bar div{background:#edf0f2;border-radius:12px}.bar i{display:block;height:14px;background:#41689e;border-radius:10px}
.bar+.bar i{background:#0b8b73}strong{text-align:right}summary{cursor:pointer;color:#08645b;font-weight:600}
@media print{details>*{display:block}section{break-inside:avoid}}</style>
<small>ORQUESTADOR / SPEC-207 · PILOTO LOCAL</small>
<h1>Codex solo y en equipo</h1>
<p>${esc(rows[0].model)} · 12 parejas · 24 ejecuciones. Las barras suman aciertos de tres pruebas. Las tablas muestran medianas por columna y el número de cierres autónomos. Abre cada detalle para ver las iteraciones y el equipo real.</p>
<p>En OrchestrateBench se puntúa el resultado final. En WorkflowArena se cuentan controles de contenido G del CSV, con transcripción común de interlocutores. La última prueba incluye los nombres de campos y pide contraste independiente. Son adaptaciones locales y no resultados de clasificación oficial. Una entrega vacía obtiene un punto estructural por ausencia de campos inventados. Consulta también los cierres.</p>
${Object.keys(names).map(k=>section(k,rows.filter(r=>r.id.startsWith(k)))).join('')}
<section><small>TOTALES · INCLUYE DIAGNÓSTICO</small><h2>Consumo de la serie</h2>
<div class="scroll"><table><tr><th>12 encargos</th><th>Σ segundos</th><th>Brutos</th><th>Caché</th><th>Nueva + salida</th><th>Salida</th><th>Llamadas</th></tr>${overview}</table></div>
<p>Se suman las duraciones de cada encargo aunque algunos coincidieron en el tiempo. El diagnóstico exige delegación cuando hay equipo y se incluye en el total, por lo que la cifra no estima el coste del uso habitual.</p></section>
<p>Brutos incluye entrada y salida. Nueva + salida resta la entrada ya en caché, sin simular su desactivación. Llamadas suma decisiones y registros de uso de especialistas. Las tandas indican delegaciones agrupadas. El tiempo excluye la apertura de Electron y la puntuación externa. Un cierre tampoco garantiza una entrega correcta.</p>
</html>`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const all = [];
  for (const [index,dir] of process.argv.slice(2,4).entries()) {
    const rows = [];
    for (const p of pairs(index===1)) for (const mode of p.modes)
      rows.push(JSON.parse(await readFile(join(dir,[p.id,p.iteration,mode].join('-')+'.json'),'utf8')));
    all.push(...pairedSummary(rows));
  }
  if (new Set(all.map(r=>r.model)).size !== 1) throw Error('Se requieren los mismos modelos');
  await writeFile(process.argv[4],html(all));
}
