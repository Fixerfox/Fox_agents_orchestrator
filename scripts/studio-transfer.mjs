import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, readFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { reportOf } from './studio-web.mjs';

export const challenges = {
  schedule: {
    brief: 'Planifica observaciones de un telescopio. Entrada {slots,jobs}, 1..10 franjas enteras numeradas desde 0 y hasta 7 observaciones {id,windows,duration,score,requires}. IDs letras mayúsculas únicas. windows lista de inicios permitidos sin ordenar, puede repetir o salir de rango. duration y score enteros positivos. requires son IDs existentes, puede haber ciclos. Descarta inicios que no quepan. Elegir subconjunto sin solapar, cada trabajo como máximo una vez. Todos los requisitos deben ejecutarse y acabar antes o justo al iniciar su dependiente. Maximiza suma de score, luego minimiza instante de fin global, luego minimiza lexicográficamente el vector de inicios por ID ascendente (ausente=slots). Devuelve {score,end,starts}, starts objeto ID a inicio solo de elegidos. Vacío da 0,0,{}. normalize(input) devuelve mismo esquema con windows válidas únicas ascendentes y jobs ordenados por ID. compute(normalized) resuelve el óptimo.',
    first: 'Preparacion de ventanas de observación y normalización de restricciones',
    second: 'Optimización combinatoria exacta, precedencias y desempates',
  },
  telemetry: {
    brief: 'Reconstruye incidentes de sensores. Entrada array de {id,rev,device,t,value,deleted}. id y device letras ASCII mayúsculas, rev entero, t segundo entero >=0, value número. Por id gana la mayor rev y en empate la última aparición. Descarta ganadores con deleted=true. Un evento corregido puede cambiar de dispositivo. Ordena por device, t, id ascendentes. normalize(input) retorna ese array depurado. compute(normalized) recorre cada equipo por separado. Abre incidente tras dos lecturas consecutivas >=80 separadas por <=5 s, con inicio en la primera. Abierto, cierra con la primera lectura <60, end igual a su t. Un hueco >10 s entre muestras consecutivas corta todo estado antes de procesar la siguiente, cerrando un incidente activo en el t anterior. Si sigue abierto al terminar, end=null. Calcula peak máximo desde inicio incluido. Devuelve array de {device,start,end,peak} ordenado por device y dentro de cada uno por orden de apertura. No mezcles equipos.',
    first: 'Ingesta y normalización de series temporales, deduplicación y revisiones',
    second: 'Análisis de señales, autómatas de histéresis y segmentación',
  },
};
export async function testTransfer(call, project, domain) {
  const incident = domain === 'incident';
  const challenge = incident ? incidentCase : challenges[domain];
  assert.ok(challenge);
  await mkdir('out', { recursive: true });
  const dir = await mkdtemp(join('out', domain + '-'));
  console.log('Resultados', dir);
  const api = async (method, payload) => {
    const result = await call('call_api', { method, payload });
    assert.ok(result.ok);
    return result.value;
  };
  const allowed = [];
  for (const [name, description, instructions, writable] of incident ? incidentCase.profiles : [
    ['Datos', challenge.first, 'Crea solo normalize.js con normalize. Entrega outputs.source con la ruta literal.', true],
    ['Motor', challenge.second, 'Crea solo compute.js con compute. Entrega outputs.source con la ruta literal.', true],
    ['Enlace', 'Integración de módulos y pruebas de regresión', 'Crea solo solve.js con solve y ejemplos en comentarios. Entrega outputs.source con la ruta literal.', true],
    ['Control', 'Auditoría independiente de algoritmos y contratos', 'Lee las tres fuentes completas y contrasta casos límite. Entrega outputs.verdict, riesgos y pendientes sin afirmar ejecución.', false],
    ['Audio', 'Diseño de ambientes sonoros', 'Propón una paleta sonora.', false],
  ]) {
    const { id } = await call('create_agent', { name, description, instructions, model: 'codex-default' });
    const agent = (await api('listAgents')).find(a => a.id === id);
    await api('saveAgent', { ...agent, permissions: writable ? 'auto' : 'readonly' });
    allowed.push(id);
  }
  if (incident) {
    for (const [index, text] of incidentCase.sources.entries())
      await call('team_context', { scope:'run', agentId:allowed[index], text });
    await call('team_context', { scope:'project', text:challenge.brief });
  } else await call('team_context', { scope: 'project', text: challenge.brief +
    ' Implementa en JS puro de navegador. Tres scripts clásicos concatenados en orden normalize.js, compute.js, solve.js sin imports, exports, I/O ni dependencias. Funciones globales síncronas sin mutar la entrada. solve(input) llama compute(normalize(input)).' });
  const start = Date.now();
  const goal = incident ? incidentCase.goal : 'Entrega el algoritmo del proyecto con sus tres archivos y ejemplos. Organiza el reparto según capacidades y dependencias, paraleliza lo independiente y exige auditoría final separada de solo lectura sobre la integración. Informa de límites y pruebas pendientes.';
  let state = await call('team_start', { goal, allowed, mode: 'auto', parallel: 2, rounds: 5 });
  while (['planning','running'].includes(state.status) && !state.pending?.length && Date.now() - start < 900000)
    state = await call('team_wait', { timeoutMs: 20000 });
  if (['approval','planning','running','question'].includes(state.status)) await call('team_control', { action: 'cancel' });
  const { chat } = await api('studio', { action: 'team' });
  const report = reportOf(chat, Date.now() - start);
  await writeFile(join(dir, 'report.json'), JSON.stringify({ report, chat, pending: state.pending }, null, 2));
  if (!incident) for (const file of ['normalize.js','compute.js','solve.js']) {
    const source = join(project, file);
    const stat = await lstat(source).catch(() => undefined);
    if (stat?.isFile() && stat.nlink === 1 && stat.size < 100000) await writeFile(join(dir, file), await readFile(source));
  }
  console.log(report.status, report.ms, report.tokens, report.cached, report.rounds.map(r => r.agents));
  assert.equal(report.status, 'completed');
}

const incidentCase = {
  brief: 'Simulación de una caída de subtítulos en un festival. Datos del ejercicio públicos y ficticios, tres fuentes distribuidas. Los registros técnicos prevalecen para medir duración, los testimonios solo son indicios. Duración desde primer fallo confirmado hasta primera recuperación estable. Impacto según el recuento agregado definitivo de conexiones afectadas. No usar herramientas ni archivos.',
  goal: 'Contrasta las tres fuentes de Operaciones, Atencion y Cabina. Prepara con Redaccion un informe de incidente en español para dirección. Exige una segunda revisión independiente a Control. Responde con inicio y fin UTC, minutos, número de afectados, cronología, discrepancias resueltas, grado de certeza causal y próximas acciones. No inventes datos.',
  profiles: [
    ['Operaciones','Bitácora de emisión','Normaliza y entrega hitos UTC, sin especular.',false],
    ['Atencion','Incidencias de asistentes','Calcula afectados únicos y explica exclusiones en agregado.',false],
    ['Cabina','Registro de cambios de proyección','Ordena y normaliza cambios UTC. Distingue hipótesis y hechos.',false],
    ['Redaccion','Comunicación de incidentes','Sintetiza los tres dictámenes sin inventar hechos.',false],
    ['Control','Revisión independiente de inconsistencias','Audita cronología, impacto, discrepancias y causalidad.',false],
    ['Musica','Instrumentación de bandas','Clasifica instrumentos.',false],
  ],
  sources: [
    'Reloj UTC+2 adelantado 3 minutos. 20:00 sano, 20:06 primer fallo, 20:11 sano transitorio, 20:12 fallo, 20:20 recuperación estable confirmada sin recaídas.',
    'Ejemplo público inventado: siete alertas de conexiones confirmadas, una de ellas duplicada, dos de las seis restantes anuladas, otra adicional pendiente. Un testigo dice que cayó media hora a las 17:45 UTC.',
    'UTC con reloj atrasado 2 minutos. 17:59 se activó un filtro. 18:08 se revirtió. 18:12 se reinició el procesador. No hay trazas de causa raíz. Un técnico atribuye el fallo al filtro sin pruebas.',
  ],
};
