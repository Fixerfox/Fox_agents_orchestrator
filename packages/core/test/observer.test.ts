import { describe, expect, it } from 'vitest';
import {
  OBSERVATIONS_VERSION,
  OBSERVER_MODEL,
  checkEvidence,
  decideFinding,
  defaultSettings,
  findingMarkdown,
  mergeFindings,
  newObserverState,
  normalizeSettings,
  observationsMarkdown,
  observationsName,
  observe,
  observerAdvice,
  observerMax,
  observerModel,
  observerRequest,
  outputReaders,
  quoteLine,
  silences,
  validateSettings,
  type Diagram,
  type FindingEvidence,
  type MergeInput,
  type ObservationDoc,
  type ObserverState,
  type RunEvent,
} from '../src';

const T0 = Date.parse('2026-12-10T10:00:00.000Z');
const MIN = 60_000;
let seq = 0;
/** Un evento `min` minutos después de empezar. */
const ev = (type: string, body: Record<string, unknown> = {}, min = 0): RunEvent => ({ runId: 'r1', seq: ++seq, ts: new Date(T0 + min * MIN).toISOString(), type, ...body }) as unknown as RunEvent;

function run(events: RunEvent[], state: ObserverState = newObserverState()) {
  const signals = events.flatMap((e) => {
    const r = observe(state, e);
    state = r.state;
    return r.signals;
  });
  return { state, signals, kinds: signals.map((s) => s.kind) };
}
const step = (nodeId: string, from: number, to: number, text = 'hecho') => [ev('node.started', { nodeId }, from), ev('agent.request', { nodeId, agentId: 'a' }, from), ev('node.finished', { nodeId, status: 'succeeded', output: { text, files: [] } }, to)];

describe('SPEC-105 · ajustes', () => {
  it('[R105.1] apagado por defecto, con Sonnet y 20 consultas; valida los valores', () => {
    const s = defaultSettings();
    expect(s.developerMode).toBeUndefined();
    expect(observerModel(s)).toBe(OBSERVER_MODEL);
    expect(OBSERVER_MODEL).toBe('claude-sonnet-5-5');
    expect(observerMax(s)).toBe(20);
    expect(validateSettings({ ...s, developerMode: true, observerModel: 'claude-opus-5-5', observerMax: 100, orchestratorCode: 'D:/orq' })).toEqual([]);
    expect(validateSettings({ ...s, developerMode: 'sí', observerModel: 'otro', observerMax: 0, orchestratorCode: 3 }).map((p) => p.field)).toEqual(['developerMode', 'observerModel', 'observerMax', 'orchestratorCode']);
    expect(normalizeSettings({ ...s, developerMode: true, observerMax: 101, orchestratorCode: '  D:/orq ' })).toMatchObject({ developerMode: true, orchestratorCode: 'D:/orq' });
    expect(normalizeSettings({ ...s, observerMax: 101 }).observerMax).toBeUndefined();
  });
});

describe('SPEC-105 · señales', () => {
  it('[R105.3] avisos, errores, reintentos, ramas sin aislar y preguntas; graves las que no pueden esperar', () => {
    const { signals } = run([
      ev('supervisor.alert', { nodeId: 'a', rule: 'ai-review', severity: 'warning', gravity: 'high', detail: 'Falta la música' }),
      ev('supervisor.alert', { nodeId: 'a', rule: 'isolation-failed', severity: 'warning', detail: 'No se pudo aislar' }),
      ev('error', { nodeId: 'a', message: 'Se cortó', retriable: true }),
      ev('error', { message: 'Sin sesión', retriable: false }),
      ev('node.retrying', { nodeId: 'a', attempt: 2, max: 3, message: 'Otra vez' }),
      ev('agent.question', { nodeId: 'a', questionId: 'q1', text: '¿Seguimos?' }),
    ]);
    expect(signals.map((s) => [s.kind, s.grave])).toEqual([['alert', true], ['not-isolated', false], ['error', false], ['error', true], ['retry', false], ['question', true]]);
    expect(signals[5]).toMatchObject({ nodeId: 'a', questionId: 'q1' });
  });

  it('[R105.3] el mismo archivo solo cuenta si los dos pasos trabajan a la vez', () => {
    const file = (nodeId: string, min: number) => ev('file.produced', { nodeId, path: 'PLAN.md' }, min);
    expect(run([ev('node.started', { nodeId: 'a' }), ev('node.started', { nodeId: 'b' }), file('a', 1), file('b', 2)]).kinds).toEqual(['same-file']);
    expect(run([...step('a', 0, 1).slice(0, 2), file('a', 1), ev('node.finished', { nodeId: 'a', status: 'succeeded' }, 1), ev('node.started', { nodeId: 'b' }, 2), file('b', 3)]).kinds).toEqual([]);
  });

  it('[R105.3] un paso mucho más lento que los demás, y una espera larga en la cola', () => {
    expect(run([...step('a', 0, 2), ...step('b', 0, 3), ...step('c', 0, 2), ...step('d', 0, 3), ...step('lento', 0, 30)]).kinds).toEqual(['slow']);
    expect(run([ev('node.queued', { nodeId: 'a' }, 0), ev('node.started', { nodeId: 'a' }, 15)]).kinds).toEqual(['wait']);
  });

  it('[R105.3] una salida que pide algo que ninguna conexión lee, y solo si de verdad lo pide', () => {
    const d: Diagram = {
      id: 'd',
      name: 'D',
      schemaVersion: 1,
      nodes: [{ id: 'entry', kind: 'entry' }, { id: 'audita', kind: 'agent', agentId: 'x' }, { id: 'decide', kind: 'agent', agentId: 'x' }, { id: 'r', kind: 'router' }, { id: 'output', kind: 'output' }],
      edges: [{ id: '1', from: 'entry', to: 'audita' }, { id: '2', from: 'audita', to: 'decide' }, { id: '3', from: 'decide', to: 'r' }, { id: '4', from: 'r', to: 'output' }],
    } as Diagram;
    const readers = outputReaders(d, () => undefined);
    const of = (nodeId: string, text: string) => run(step(nodeId, 0, 1, text), newObserverState(readers)).signals;
    expect(of('audita', 'Informe.\n\n**RUTA: PROTOTIPO**')[0]).toMatchObject({ kind: 'unread-output' });
    expect(of('audita', 'VEREDICTO: RECHAZADO por la música')[0]).toMatchObject({ kind: 'unread-output' });
    expect(of('decide', 'RUTA: PROTOTIPO')).toEqual([]);
    expect(of('audita', 'No hubo que rehacer nada, y la ruta: normal')).toEqual([]);
  });

  it('[R105.4] el silencio son 10 minutos sin nada; escribir, esperar a la persona o estar en pausa no lo son', () => {
    const { state } = run([ev('node.started', { nodeId: 'a' }), ev('agent.request', { nodeId: 'a', agentId: 'x' })]);
    expect(silences(state, T0 + 9 * MIN).signals).toEqual([]);
    const quiet = silences(state, T0 + 10 * MIN);
    expect(quiet.signals.map((s) => s.kind)).toEqual(['silence']);
    // Se dice una vez por silencio.
    expect(silences(quiet.state, T0 + 20 * MIN).signals).toEqual([]);
    const writing = run([ev('token.stream', { nodeId: 'a', text: 'un' }, 8)], state);
    expect(writing.signals).toEqual([]);
    expect(silences(writing.state, T0 + 17 * MIN).signals).toEqual([]);
    expect(silences(run([ev('agent.question', { nodeId: 'a', questionId: 'q', text: '¿?' }, 1)], state).state, T0 + 60 * MIN).signals).toEqual([]);
    expect(silences(run([ev('run.paused', {}, 1)], state).state, T0 + 60 * MIN).signals).toEqual([]);
  });
});

const OK: FindingEvidence = { ok: true, about: 'supervisor.alert:ai-review', seq: 4 };
const doc = (over: Partial<ObservationDoc> = {}): ObservationDoc => ({ schemaVersion: OBSERVATIONS_VERSION, runId: 'abcdef12-34', diagramId: 'd', diagramName: 'Juego de mesa', startedAt: '2026-12-10T10:00:00.000Z', consults: 1, maxConsults: 20, skipped: [], usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }, next: 1, findings: [], ...over });
const report = (over: Partial<MergeInput['reported'][number]> = {}): MergeInput['reported'][number] => ({ title: 'Las ramas no se aíslan', type: 'app', severity: 'high', what: 'Pasa en 8', evidence: [OK], ...over });
const merge = (d: ObservationDoc, reported: MergeInput['reported'], over: Partial<MergeInput> = {}) => mergeFindings({ doc: d, reported, retire: [], others: [], now: '2026-12-10T11:00:00.000Z', ...over });

describe('SPEC-105 · hallazgos', () => {
  it('[R105.10] comprueba que el evento existe y que la cita está en el archivo', async () => {
    const alert = ev('supervisor.alert', { nodeId: 'a', nodePath: ['s'], rule: 'ai-review' });
    const read = async (f: string) => (f === 'gdd.md' ? 'uno\ndos\nLa música tiene   tres temas\n' : undefined);
    const list = await checkEvidence([{ seq: alert.seq }, { seq: 99_999 }, { file: 'gdd.md', line: 9, quote: 'La música tiene tres temas' }, { file: 'gdd.md', quote: 'No está en el texto' }, { file: 'otro.md', quote: 'La música tiene tres temas' }], [alert], read);
    expect(list.map((e) => e.ok)).toEqual([true, false, true, false, false]);
    expect(list[0]).toMatchObject({ step: 's/a', about: 'supervisor.alert:ai-review' });
    // La línea es la de verdad, no la que dijo.
    expect(list[2]!.line).toBe(3);
    // Una cita muy corta está en cualquier archivo.
    expect(quoteLine('uno\ndos', 'dos')).toBeUndefined();
  });

  it('[R105.10] sin ninguna prueba válida queda «Sin confirmar» y con gravedad baja', () => {
    const { doc: d } = merge(doc(), [report({ evidence: [{ ok: false, about: 'event', seq: 9 }] }), report({ title: 'Otro' })]);
    expect(d.findings.map((f) => [f.id, f.confirmed, f.severity])).toEqual([['H1', false, 'low'], ['H2', true, 'high']]);
    expect(observationsMarkdown(d)).toMatch(/## La aplicación[\s\S]*H2[\s\S]*## Sin confirmar[\s\S]*H1/);
  });

  it('[R105.13] no repite: suma las pruebas al que ya hay, aunque cambien los acentos del título', () => {
    const first = merge(doc(), [report()]);
    const second = merge(first.doc, [report({ title: 'las ramas no se aislan.', evidence: [OK, { ...OK, seq: 8 }] })]);
    expect(second.doc.findings).toHaveLength(1);
    expect(second.doc.findings[0]!.evidence.map((e) => e.seq)).toEqual([4, 8]);
    expect(second.changes.map((c) => c.action)).toEqual(['updated']);
    // Lo mismo otra vez no cambia nada.
    expect(merge(second.doc, [{ ...report({ title: second.doc.findings[0]!.title }), evidence: [OK] }]).changes).toEqual([]);
  });

  it('[R105.13] si sigue abierto en otra ejecución del mismo diagrama, dice en cuál y cuántas van', () => {
    const before = { doc: { ...merge(doc(), [report()]).doc, runId: 'vieja' }, file: '.orquestador/observaciones/vieja.md' };
    const f = merge(doc(), [report()], { others: [before] }).doc.findings[0]!;
    expect(f.before).toEqual({ times: 2, runId: 'vieja', document: before.file });
    expect(merge(doc(), [report()], { others: [{ ...before, doc: { ...before.doc, diagramId: 'otro' } }] }).doc.findings[0]!.before).toBeUndefined();
  });

  it('[R105.14] no toca el estado ni la nota; uno descartado solo vuelve con pruebas de otro tipo', () => {
    let d = merge(doc(), [report()]).doc;
    d = decideFinding(d, 'H1', { state: 'fixed', note: ' Arreglado ' })!;
    d = merge(d, [report({ id: 'H1', what: 'Pasa en 9' })]).doc;
    expect(d.findings[0]).toMatchObject({ state: 'fixed', note: 'Arreglado', what: 'Pasa en 9' });
    // Lo que la persona ya miró no se retira.
    expect(merge(d, [], { retire: ['H1'] }).doc.findings).toHaveLength(1);
    expect(decideFinding(d, 'H9', { state: 'fixed' })).toBeUndefined();
    const dismissed = { doc: decideFinding(d, 'H1', { state: 'dismissed' })!, file: 'x.md' };
    expect(merge(doc({ runId: 'r2' }), [report()], { others: [dismissed] }).doc.findings).toEqual([]);
    expect(merge(doc({ runId: 'r2' }), [report({ evidence: [{ ok: true, about: 'docs/a.md', file: 'docs/a.md', quote: 'algo que se ve' }] })], { others: [dismissed] }).doc.findings).toHaveLength(1);
    expect(merge(merge(doc(), [report()]).doc, [], { retire: ['H1'] }).changes.map((c) => c.action)).toEqual(['retired']);
  });

  it('[R105.15] los secretos se ocultan antes de guardar, también en la nota', () => {
    const key = `sk-ant-api03-${'a'.repeat(40)}`;
    const d = merge(doc(), [report({ what: `La clave es ${key}` })]).doc;
    expect(JSON.stringify(d)).not.toContain(key);
    expect(JSON.stringify(decideFinding(d, 'H1', { note: key }))).not.toContain(key);
  });

  it('[R105.12] el documento: nombre, cabecera, tabla y secciones; sin hallazgos, lo dice', () => {
    expect(observationsName(doc())).toBe('2026-12-10-juego-de-mesa-abcdef12');
    expect(observationsMarkdown(doc())).toContain('No se ha encontrado ningún fallo ni mejora.');
    const d = merge(doc(), [report({ title: 'A | B', fix: 'Aislar' })]).doc;
    const md = observationsMarkdown(d);
    expect(md).toContain('| H1 | A \\| B | Alta | La aplicación | Pendiente |');
    expect(md).toContain('**Arreglo propuesto:** Aislar');
    expect(findingMarkdown(d.findings[0]!)).toContain('evento 4');
  });
});

describe('SPEC-105 · lo que recibe el Observador', () => {
  const D: Diagram = { id: 'd', name: 'Juego', schemaVersion: 1, nodes: [{ id: 'entry', kind: 'entry' }, { id: 'a', kind: 'agent', agentId: 'ag', label: 'Documento', task: 'Escribe' }, { id: 'output', kind: 'output' }], edges: [{ id: '1', from: 'entry', to: 'a' }, { id: '2', from: 'a', to: 'output' }] };
  it('[R105.7] señales, pasos, diagrama, implicados y sus hallazgos; lo recortado se marca y dice dónde leerlo', async () => {
    const long = 'x'.repeat(9000);
    const events = [ev('node.started', { nodeId: 'entry', input: { text: 'Haz un juego', files: [] } }), ev('node.started', { nodeId: 'a' }), ev('agent.request', { nodeId: 'a', agentId: 'ag', task: 'Escribe el GDD' }), ev('node.finished', { nodeId: 'a', status: 'succeeded', output: { text: long, files: ['gdd.md'] } }, 2)];
    const old = decideFinding(merge(doc(), [report({ title: 'Ya descartado' })]).doc, 'H1', { state: 'dismissed', note: 'Es normal' })!;
    const r = await observerRequest({
      observe: { model: 'm', maxConsults: 20 },
      final: false,
      events,
      signals: [{ kind: 'alert', grave: true, text: 'Falta la música', seqs: [7], nodeId: 'a', path: [] }],
      root: D,
      template: () => undefined,
      agent: async () => ({ name: 'Escritora', purpose: 'Escribe documentos' }),
      labelOf: () => 'Documento',
      doc: merge(doc(), [report()]).doc,
      others: [{ doc: { ...old, runId: 'otra' }, file: 'otra.md' }],
      runDir: 'D:/runs/r1',
      question: { text: '¿Seguimos?', options: ['Sí'], nodeId: 'a', path: [] },
    });
    expect(r.order).toBe('Haz un juego');
    expect(r.signals).toContain('[alert, grave] a «Documento»: Falta la música (evento 7)');
    expect(r.steps).toContain('a «Documento» · terminado · 120 s · agente ag');
    expect(r.diagram).toContain('«Documento»');
    expect(r.involved).toContain('Agente «Escritora»: Escribe documentos');
    expect(r.involved).toContain('Tarea: Escribe el GDD');
    expect(r.involved).toContain(`[RECORTADO: faltan 3000 caracteres; está entero en D:/runs/r1/events.jsonl, en la línea con "seq":${events[3]!.seq}]`);
    expect(r.findings).toContain('H1 [app/high, pending] Las ramas no se aíslan');
    expect(r.findings).toContain('Ya descartado (la persona dice: Es normal)');
    expect(r.question).toEqual({ text: '¿Seguimos?', options: ['Sí'], step: 'a «Documento»' });
  });

  it('[R105.11] la opinión vale mientras la pregunta siga abierta', () => {
    const advice = ev('observer.advice', { nodeId: 'a', questionId: 'q', option: 'Seguir', reason: 'Está hecho', evidence: [] });
    const asked = [ev('agent.question', { nodeId: 'a', questionId: 'q', text: '¿?' }), advice];
    expect(observerAdvice(asked).get('q')).toEqual({ option: 'Seguir', reason: 'Está hecho', evidence: [] });
    expect(run(asked).kinds).toEqual(['question']);
  });
});
