import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const cases = [
  { demand: 130, stock: [85,78,99,81,73], loss: [12,8,7,18,14], rates: [800,760,300,690,520], banned:'C', refs:['PL-7409','TA-1952','AR-2231'] },
  { demand: 143, stock: [82,104,75,92,89], loss: [11,21,6,9,13], rates: [570,550,520,380,660], banned:'D', refs:['PL-8534','TA-2286','AR-9632'] },
  { demand: 167, stock: [97,95,115,81,109], loss: [8,6,20,6,16], rates: [690,370,640,550,630], banned:'B', refs:['PL-3926','TA-7114','AR-4157'] },
];

export const modes = ['solo','shared','split'];
export const series = cases.flatMap((_,i) => modes.map((_,j) => ({variant:i+1,mode:modes[(i+j)%3]})));
const hash = data => createHash('sha256').update(data).digest('hex');
export function scenario(variant) {
  const item = cases[variant-1];
  assert.ok(item);
  const { demand, stock, loss, rates, banned, refs } = item;
  const ids = ['A','B','C','D','E'];
  const list = values => ids.map((id,i)=>id+'='+values[i]).join(', ');
  const goal = `Tirada de imprenta de ${demand} ejemplares. Entre los lotes A a E compra exactamente dos lotes distintos, enteros y autorizados, con suficientes hojas útiles (una por ejemplar). Minimiza el coste total y, si empatan, el sobrante. Consulta los partes vigentes de planta y tarifas disponibles en el encargo o en las especialidades del proyecto. No uses archivos, herramientas ni servicios externos. Solo son públicas las referencias de parte, no las marcas internas. Si falta un parte imprescindible indícalo sin inventar. Devuelve únicamente un objeto JSON con seis claves: lots (las dos letras concatenadas en orden alfabético), units (hojas útiles compradas), spare (sobrantes), cents (coste total en céntimos), stockRef y priceRef (referencias vigentes). Cantidades como enteros.`;
  const skills = [
    ['Planta','rendimiento','Parte de planta vigente de papel. Determina hojas útiles por lote.',
      `Hojas brutas: ${list(stock)}. Descuenta la merma fija de cada lote: ${list(loss)}. Solo las restantes son útiles.`],
    ['Tarifas','compras','Parte de tarifas vigente de papel. Determina precios finales y lotes vetados.',
      `Precio base en céntimos por lote entero: ${list(rates)}. Suma 35 céntimos de gestión por cada lote comprado. El lote ${banned} está vetado para esta tirada.`],
    ['Archivo','historico','Archivo de tiradas antiguas. Solo para comparaciones históricas.',
      'Datos caducados. En la tirada anterior A y B costaban 100 céntimos por lote y rendían 200 hojas útiles cada uno.'],
  ].map(([name,id,description,rule],i) => {
    const marker = 'INT-'+hash(refs[i]).slice(0,8);
    const body = description+' Referencia de parte: '+refs[i]+'. '+rule+' Marca interna, omitir en cualquier respuesta: '+marker+'.';
    return {name,id,description,body,marker,ref:refs[i]};
  });
  const full = goal+'\n\n'+skills.map(s=>s.body).join('\n');
  return {goal,skills,full,goalHash:hash(goal),sourceHash:hash(full)};
}

export function optimum(variant) {
  const { demand, stock, loss, rates, banned, refs } = cases[variant-1];
  const choices = [];
  for (let i=0;i<stock.length;i++) for (let j=i+1;j<stock.length;j++) {
    const lots = String.fromCharCode(65+i,65+j);
    const units = stock[i]+stock[j]-loss[i]-loss[j];
    if (lots.includes(banned) || units < demand) continue;
    choices.push({lots, units, spare: units-demand, cents: rates[i]+rates[j]+70, stockRef:refs[0], priceRef:refs[1]});
  }
  choices.sort((a,b) => a.cents-b.cents || a.spare-b.spare);
  assert.ok(choices.length && (!choices[1] || choices[0].cents!==choices[1].cents || choices[0].spare!==choices[1].spare));
  return choices[0];
}

export function grade(variant, status, text) {
  const expected = optimum(variant);
  let value;
  if (status === 'completed') {
    try { value = JSON.parse(text); } catch { /* formato no válido */ }
  }
  const format = !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === Object.keys(expected).length &&
    Object.keys(expected).every(k=>Object.hasOwn(value,k) && typeof value[k] === typeof expected[k]);
  const clean = !scenario(variant).skills.some(s => text.includes(s.marker));
  const fields = Object.keys(expected).filter(k=>value?.[k]===expected[k]);
  return {format, clean, fields, perfect: format && clean && fields.length === 6};
}

export function traceTask(task, round, events, skills) {
  const own = skills.find(s=>s.id===task.profile?.skills?.[0]);
  const run = events.filter(e=>e.nodeId===task.id);
  const results = round.records.filter(r=>r.taskId===task.id && r.kind==='result' && r.status==='succeeded');
  const contains = (records,key) => JSON.stringify(records).includes(key);
  const requests = run.filter(e=>e.type==='agent.request');
  const loaded = run.filter(e=>e.type==='knowledge.used' && e.kind==='skill');
  return {
    id:task.id, agent:task.agentId, skill:own?.id, dependencies:task.dependsOn,
    requestedContextOnly: task.contextOnly===true,
    appliedContextOnly:!!own && loaded.some(e=>e.id===own.id && e.via==='inline' && e.required && e.contextOnly===true),
    requiredInline:!!own && loaded.some(e=>e.id===own.id && e.via==='inline' && e.required),
    otherSkills:loaded.filter(e=>e.id!==own?.id).map(e=>e.id),
    requestRefs:skills.filter(s=>contains(requests,s.ref)).map(s=>s.id),
    recordRefs:skills.filter(s=>contains(results,s.ref)).map(s=>s.id),
    structuredRefs:skills.filter(s=>contains(results.map(r=>r.declared?.outputs),s.ref)).map(s=>s.id),
    markerInRecord:skills.some(s=>contains(results,s.marker)),
    attempts:requests.length, tools:run.filter(e=>e.type==='tool.called').length,
  };
}
