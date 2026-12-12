import { describe, expect, it } from 'vitest';
import { MockAgent, MockDecider, Orchestrator, UNFINISHED_CONTINUE, runMetrics, type ConfirmRequest, type ConfirmVerdict, type EvidenceSource, type RunEvent, type RunVerification, type SupervisorReview, type SupervisorVerdict } from '../src';
import { outOfScopeLevel } from '../src/execution/run/supervisor-confirm';
import { chain, ofType } from './helpers';

type Scripts = ConstructorParameters<typeof MockAgent>[0];
const OK: SupervisorVerdict = { ok: true, reason: '', summary: 'Hecho', severity: 'none' };
const GRAVE: SupervisorVerdict = {
  ok: false,
  reason: 'Usa $ENVIRONMENT sin definirla',
  summary: 'Escribió el pipeline de despliegue',
  severity: 'high',
  problems: [
    { text: '$ENVIRONMENT sin definir', evidence: 'ci/deploy.yml:12' },
    { text: 'Falta scripts/smoke.sh', evidence: 'ci/deploy.yml:40' },
  ],
};

interface Rig {
  supervise?: (q: SupervisorReview) => Promise<SupervisorVerdict>;
  confirm?: (r: ConfirmRequest) => Promise<ConfirmVerdict>;
  verifyRun?: (r: RunVerification) => Promise<{ met: boolean; missing: string }>;
  evidence?: EvidenceSource;
}

function rig(scripts: Scripts, o: Rig) {
  const reviews: SupervisorReview[] = [];
  const confirms: ConfirmRequest[] = [];
  const decider = new MockDecider({
    ...(o.supervise ? { supervise: (q) => (reviews.push(q), o.supervise!(q)) } : {}),
    ...(o.confirm ? { confirm: (r) => (confirms.push(r), o.confirm!(r)) } : {}),
    ...(o.verifyRun ? { verifyRun: (r) => o.verifyRun!(r) } : {}),
  });
  const orch = new Orchestrator({ getAdapter: () => new MockAgent(scripts), decider, supervisor: { review: () => true }, checks: { ...(o.evidence ? { evidence: o.evidence } : {}) } });
  const go = async (ids: string[]) => {
    const h = orch.start(chain(ids), 'Plantillas de CI/CD');
    const asked: Extract<RunEvent, { type: 'agent.question' }>[] = [];
    h.bus.subscribe((e) => {
      if (e.type !== 'agent.question') return;
      asked.push(e);
      setTimeout(() => h.answer(e.questionId, UNFINISHED_CONTINUE), 0);
    });
    const r = await h.result;
    return { ...r, asked };
  };
  return { reviews, confirms, go };
}

const notes = (events: readonly RunEvent[]) => ofType(events, 'supervisor.note').map((n) => n.text);

describe('SPEC-110 · A · diff incompleto', () => {
  it('[R110.1][R110.13] el archivo cambiado con sed -i después de la copia va marcado; lo creado se ve entero y no', async () => {
    const { reviews, go } = rig({ a: { files: ['ci/deploy.yml'], created: ['scripts/validate.sh'], partial: [{ path: 'ci/deploy.yml', reason: 'command' }, { path: 'scripts/validate.sh', reason: 'command' }, { path: 'ci/lint.yml', reason: 'mcp' }], output: 'Pipeline listo' } }, { supervise: async () => OK });
    const { events } = await go(['a']);
    expect(ofType(events, 'file.partial').map((e) => [e.path, e.reason])).toEqual([['ci/deploy.yml', 'command'], ['scripts/validate.sh', 'command'], ['ci/lint.yml', 'mcp']]);
    // ci/lint.yml no es del paso (no hay `file`), y validate.sh lo creó: se ve entero.
    expect(reviews[0]!.evidence!.partial).toEqual([{ path: 'ci/deploy.yml', reason: 'command' }]);
  });

  it('[R110.3] lo «sin verificar» no cuenta para la gravedad y va a la nota, no a la pregunta', async () => {
    const { go } = rig({ a: {} }, { supervise: async () => ({ ...OK, unverified: ['No se ve si la variable está definida'] }) });
    const { events, asked } = await go(['a']);
    expect(asked).toEqual([]);
    expect(ofType(events, 'supervisor.alert')).toEqual([]);
    expect(notes(events)[0]).toBe('Hecho\nSin verificar: No se ve si la variable está definida');
  });
});

describe('SPEC-110 · B · confirmar antes de alarmar', () => {
  it('[R110.4][R110.7] confirma leyendo en la carpeta del paso: lo confirmado sale con su línea y lo demás, sin verificar', async () => {
    const { confirms, go } = rig({ a: { output: 'Pipeline listo' } }, {
      supervise: async () => GRAVE,
      confirm: async () => ({ confirmed: [{ text: 'Falta scripts/smoke.sh', where: 'ci/deploy.yml:40' }], refuted: [{ text: '$ENVIRONMENT sin definir', where: 'ci/deploy.yml:82' }], unverified: ['otra cosa'], usage: { inputTokens: 100, outputTokens: 10, costUsd: 0.01 } }),
    });
    const { events, asked } = await go(['a']);
    expect(confirms[0]).toMatchObject({ claims: GRAVE.problems, output: 'Pipeline listo' });
    const alert = ofType(events, 'supervisor.alert').find((a) => a.rule === 'ai-review')!;
    expect(alert).toMatchObject({ gravity: 'high', confirmed: true, unverified: 1, evidence: ['Falta scripts/smoke.sh — ci/deploy.yml:40', 'Sin verificar: otra cosa'] });
    expect(asked).toHaveLength(1);
    expect(asked[0]!.text).toContain('comprobado en ci/deploy.yml:40');
    expect(asked[0]!.text).not.toContain('otra cosa');
  });

  it('[R110.4][R110.13] la variable definida fuera del trozo de diff: desmentida al leer, ni para ni avisa', async () => {
    const { go } = rig({ a: {} }, { supervise: async () => GRAVE, confirm: async () => ({ confirmed: [], refuted: [{ text: '$ENVIRONMENT sin definir', where: 'ci/deploy.yml:82' }], unverified: ['Falta scripts/smoke.sh'] }) });
    const { events, asked, status } = await go(['a']);
    expect(status).toBe('succeeded');
    expect(asked).toEqual([]);
    expect(ofType(events, 'supervisor.alert').filter((a) => a.rule === 'ai-review')).toEqual([]);
    expect(notes(events)[0]).toContain('Sin verificar: Falta scripts/smoke.sh');
  });

  it('[R110.6] su gasto es del Supervisor; si falla, queda el veredicto de antes «sin confirmar»', async () => {
    const ok = rig({ a: {} }, { supervise: async () => GRAVE, confirm: async () => ({ confirmed: [{ text: 'x', where: 'a.yml:1' }], refuted: [], unverified: [], usage: { inputTokens: 100, outputTokens: 10, costUsd: 0.02 } }) });
    const r1 = await ok.go(['a']);
    expect(ofType(r1.events, 'agent.usage').filter((u) => u.source === 'supervisor').map((u) => u.costUsd)).toContain(0.02);
    const broken = rig({ a: {} }, { supervise: async () => GRAVE, confirm: async () => Promise.reject(new Error('sin red')) });
    const r2 = await broken.go(['a']);
    expect(ofType(r2.events, 'supervisor.alert').find((a) => a.rule === 'ai-review')).toMatchObject({ confirmed: false, gravity: 'high' });
    expect(r2.asked[0]!.text).toContain('Usa $ENVIRONMENT sin definirla');
  });

  it('[R110.4] lo que no es grave, o no cita evidencia, no se confirma', async () => {
    const { confirms, go } = rig({ a: {} }, { supervise: async () => ({ ...GRAVE, severity: 'medium' }), confirm: async () => ({ confirmed: [], refuted: [], unverified: [] }) });
    await go(['a']);
    expect(confirms).toEqual([]);
    // Grave sin evidencia citada ya cuenta como leve [R75.9]: tampoco se lee.
    const uncited = rig({ a: {} }, { supervise: async () => ({ ...GRAVE, problems: [{ text: 'mal', evidence: '' }] }), confirm: async () => ({ confirmed: [], refuted: [], unverified: [] }) });
    await uncited.go(['a']);
    expect(uncited.confirms).toEqual([]);
  });

  it('[R110.5] la comprobación final confirma lo que falta: desmentido cumple, confirmado cita la línea, sin comprobar se mantiene', async () => {
    const unmet = async () => ({ met: false, missing: 'No existe scripts/version.sh' });
    const refuted = await rig({ a: {} }, { supervise: async () => OK, verifyRun: unmet, confirm: async () => ({ confirmed: [], refuted: [{ text: 'No existe scripts/version.sh', where: 'scripts/version.sh:1' }], unverified: [] }) }).go(['a']);
    expect(refuted.status).toBe('succeeded');
    expect(ofType(refuted.events, 'supervisor.verified')[0]).toMatchObject({ met: true });
    const found = await rig({ a: {} }, { supervise: async () => OK, verifyRun: unmet, confirm: async () => ({ confirmed: [{ text: 'ci.yml llama a scripts/version.sh, que no existe', where: 'ci.yml:31' }], refuted: [], unverified: [] }) }).go(['a']);
    expect(ofType(found.events, 'supervisor.alert').find((a) => a.rule === 'requirements-unmet')).toMatchObject({ confirmed: true, detail: 'ci.yml llama a scripts/version.sh, que no existe (ci.yml:31)' });
    const unknown = await rig({ a: {} }, { supervise: async () => OK, verifyRun: unmet, confirm: async () => ({ confirmed: [], refuted: [], unverified: ['No existe scripts/version.sh'] }) }).go(['a']);
    expect(ofType(unknown.events, 'supervisor.verified')[0]).toMatchObject({ met: false });
    expect(ofType(unknown.events, 'supervisor.alert').find((a) => a.rule === 'requirements-unmet')).toMatchObject({ confirmed: false, unverified: 1 });
  });
});

describe('SPEC-110 · C · fuera de alcance con peso', () => {
  it('[R110.8][R110.13] el common.sh auxiliar que el paso justifica va a la nota, sin aviso', async () => {
    const { go } = rig({ a: {} }, { supervise: async () => ({ ...OK, outOfScope: 'Creó scripts/common.sh, que usan los tres scripts', outOfScopeFiles: ['scripts/common.sh'], outOfScopeHeavy: false }) });
    const { events } = await go(['a']);
    expect(ofType(events, 'supervisor.alert').filter((a) => a.rule === 'out-of-scope')).toEqual([]);
    expect(notes(events)[0]).toContain('Además: Creó scripts/common.sh');
  });

  it('[R110.9] avisa si pisa lo que creó otro paso (warning) o añade algo con peso (info)', async () => {
    const verdicts: Record<string, SupervisorVerdict> = { a: OK, b: { ...OK, outOfScope: 'Reescribió el README de a', outOfScopeFiles: ['README.md'], outOfScopeHeavy: false } };
    const { go } = rig({ a: { created: ['README.md'] }, b: { files: ['README.md'] } }, { supervise: async (q) => verdicts[q.step] ?? OK });
    const { events } = await go(['a', 'b']);
    expect(ofType(events, 'supervisor.alert').filter((a) => a.rule === 'out-of-scope').map((a) => a.severity)).toEqual(['warning']);
    const heavy = await rig({ a: {} }, { supervise: async () => ({ ...OK, outOfScope: 'Añadió una dependencia nueva', outOfScopeFiles: ['package.json'], outOfScopeHeavy: true }) }).go(['a']);
    expect(ofType(heavy.events, 'supervisor.alert').filter((a) => a.rule === 'out-of-scope').map((a) => a.severity)).toEqual(['info']);
  });

  it('[R110.9] lo declarado por otro paso cuenta como suyo; un motor que no da archivos ni peso avisa como antes', () => {
    const v: SupervisorVerdict = { ...OK, outOfScope: 'tocó la API', outOfScopeFiles: ['src/api/x.ts'], outOfScopeHeavy: false };
    expect(outOfScopeLevel(v, 'b', { created: new Map(), declared: new Map([['a', ['src/api']]]) })).toBe('warning');
    expect(outOfScopeLevel(v, 'a', { created: new Map(), declared: new Map([['a', ['src/api']]]) })).toBe('note');
    expect(outOfScopeLevel({ ...OK, outOfScope: 'algo' }, 'a', { created: new Map(), declared: new Map() })).toBe('warning');
  });
});

describe('SPEC-110 · D · el contexto que le falta', () => {
  it('[R110.11][R110.13] la revisión recibe las notas de los pasos anteriores, para el trabajo que hizo otro', async () => {
    const said: Record<string, string> = { a: 'Ejecutó las pruebas de los scripts: 12/12 en verde', b: 'Documentó el README' };
    const { reviews, go } = rig({ a: {}, b: { output: 'README: probado' } }, { supervise: async (q) => ({ ...OK, summary: said[q.step] ?? 'x' }) });
    await go(['a', 'b']);
    expect(reviews[0]!.previous).toBeUndefined();
    expect(reviews[1]!.previous).toEqual(['a: Ejecutó las pruebas de los scripts: 12/12 en verde']);
  });
});

describe('SPEC-110 · E · medir', () => {
  it('[R110.12] Rendimiento cuenta los avisos de revisión, los confirmados leyendo y los marcados como falsos', () => {
    const base = { runId: 'r', ts: '2026-12-12T00:00:00.000Z' };
    const events = [
      { ...base, seq: 1, type: 'run.started', diagramId: 'd', order: { text: '', files: [] } },
      { ...base, seq: 2, type: 'supervisor.alert', nodeId: 'a', rule: 'ai-review', severity: 'warning', detail: 'x', confirmed: true },
      { ...base, seq: 3, type: 'supervisor.alert', nodeId: 'a', rule: 'out-of-scope', severity: 'info', detail: 'y' },
      { ...base, seq: 4, type: 'supervisor.alert', nodeId: 'a', rule: 'loop-stuck', severity: 'warning', detail: 'z' },
      { ...base, seq: 5, type: 'supervisor.feedback', alertSeq: 3, verdict: 'false-alarm' },
    ] as unknown as RunEvent[];
    expect(runMetrics(events).reviews).toEqual({ alerts: 2, confirmed: 1, falseAlarms: 1 });
  });
});
