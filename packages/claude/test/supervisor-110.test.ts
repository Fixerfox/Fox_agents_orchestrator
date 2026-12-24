import { describe, expect, it } from 'vitest';
import { defaultSettings, type ReviewEvidence, type SupervisorReview } from '@orquestador/core';
import { ClaudeDecider, commandFiles, type QueryFn, type SdkMessage } from '../src';
import { CONFIRM_TURNS, parseConfirm } from '../src/confirm';

const answer = (result: string): SdkMessage => ({ type: 'result', subtype: 'success', is_error: false, result, usage: { input_tokens: 3, output_tokens: 1 }, total_cost_usd: 0.001 }) as SdkMessage;

/** Un decisor con una consulta simulada que guarda lo que recibe. */
function decider(result: string, codex = false) {
  const seen: { prompt: string; options: Record<string, unknown> }[] = [];
  const query: QueryFn = async function* ({ prompt, options }) {
    seen.push({ prompt: `${typeof options.systemPrompt === 'string' ? options.systemPrompt : ''}\n${String(prompt)}`, options: options as unknown as Record<string, unknown> });
    yield answer(result);
  };
  return { d: new ClaudeDecider({ query, projectRoot: '/p', settings: () => ({ ...defaultSettings(), ...(codex ? { engine: 'codex' as const } : {}) }), apiKey: async () => undefined, workFolder: async () => '/trabajo' }), seen };
}

const EVIDENCE: ReviewEvidence = { diff: '@@ -1 +1 @@\n-a\n+b', checks: [], toolErrors: { count: 0, last: [] }, stats: { created: 0, modified: 1, removed: 0 } };
const review = (more: Partial<SupervisorReview> = {}): SupervisorReview => ({ step: 'Pipelines', input: { text: 'x', files: [] }, actions: [], output: { text: 'Listo', files: [] }, ...more });

describe('SPEC-110 · diff incompleto en el motor', () => {
  it('[R110.1] lo cambiado por un comando o un MCP se marca una vez, aunque ya tuviera copia; lo de otro paso, no', () => {
    const sent = new Set(['ci/deploy.yml']);
    const partial = new Set<string>();
    const run = (changes: Parameters<typeof commandFiles>[0], reason?: 'command' | 'mcp') => [...commandFiles(changes, new Map(), sent, partial, reason)];
    expect(run([{ path: 'ci/deploy.yml', change: 'modified' }])).toEqual([{ type: 'file_partial', path: 'ci/deploy.yml', reason: 'command' }]);
    expect(run([{ path: 'ci/deploy.yml', change: 'modified' }])).toEqual([]);
    expect(run([{ path: 'ci/lint.yml', change: 'modified' }], 'mcp')).toEqual([
      { type: 'file', path: 'ci/lint.yml', change: 'modified', via: 'command' },
      { type: 'file_partial', path: 'ci/lint.yml', reason: 'mcp' },
    ]);
    expect(run([{ path: 'otro.txt', change: 'modified', uncertain: true }])).toEqual([{ type: 'file', path: 'otro.txt', change: 'modified', via: 'command', uncertain: true }]);
  });

  it('[R110.2][R110.13] la revisión sabe qué diffs están incompletos y que un trozo no prueba nada', async () => {
    const { d, seen } = decider('{"ok":true,"summary":"s"}');
    await d.supervise(review({ evidence: { ...EVIDENCE, partial: [{ path: 'ci/deploy.yml', reason: 'command' }, { path: 'ci/lint.yml', reason: 'mcp' }] } }), new AbortController().signal);
    expect(seen[0]!.prompt).toContain('Archivos con diff incompleto');
    expect(seen[0]!.prompt).toContain('ci/deploy.yml (comando), ci/lint.yml (MCP)');
    expect(seen[0]!.prompt).toContain('que una variable o una función no aparezca en el diff no significa que no exista');
  });

  it('[R110.3] lo que no puede comprobar lo pide aparte y se lee', async () => {
    const { d, seen } = decider('{"ok":true,"summary":"s","unverified":["no se ve la definición de $ENVIRONMENT"]}');
    const v = await d.supervise(review(), new AbortController().signal);
    expect(seen[0]!.prompt).toContain('"unverified"');
    expect(v.unverified).toEqual(['no se ve la definición de $ENVIRONMENT']);
  });
});

describe('SPEC-110 · confirmar leyendo', () => {
  it('[R110.4] lee en la carpeta del paso, con pocos turnos y solo lectura', async () => {
    const { d, seen } = decider('{"confirmed":[{"text":"Falta smoke.sh","where":"ci/deploy.yml:40"}],"refuted":[],"unverified":[]}');
    const v = await d.confirm({ step: 'Pipelines', claims: [{ text: 'Falta smoke.sh', evidence: 'ci/deploy.yml:40' }], dir: '/espacio/rama' }, new AbortController().signal);
    expect(v.confirmed).toEqual([{ text: 'Falta smoke.sh', where: 'ci/deploy.yml:40' }]);
    expect(v.usage).toBeDefined();
    expect(seen[0]!.options['maxTurns']).toBe(CONFIRM_TURNS);
    expect(seen[0]!.options['cwd']).toBe('/espacio/rama');
    expect(seen[0]!.prompt).toContain('Solo puedes leer y buscar');
    expect(seen[0]!.prompt).toContain('1. Falta smoke.sh — se apoya en: ci/deploy.yml:40');
    // Sin carpeta del paso, la de trabajo.
    const other = decider('{"confirmed":[],"refuted":[],"unverified":[]}');
    await other.d.confirm({ step: 'la ejecución', claims: [{ text: 'x', evidence: '' }] }, new AbortController().signal);
    expect(other.seen[0]!.options['cwd']).toBe('/trabajo');
  });

  it('[R110.4] lo «confirmado» sin archivo y línea queda sin verificar; sin respuesta legible, falla', () => {
    expect(parseConfirm('Leí todo. {"confirmed":[{"text":"a","where":"x.yml:3"},{"text":"b","where":"x.yml"}],"refuted":[{"text":"c","where":"y.yml:9"}],"unverified":["d"]}')).toEqual({
      confirmed: [{ text: 'a', where: 'x.yml:3' }],
      refuted: [{ text: 'c', where: 'y.yml:9' }],
      unverified: ['d', 'b'],
    });
    expect(() => parseConfirm('no sé')).toThrow();
  });
});

describe('SPEC-110 · fuera de alcance y contexto', () => {
  it('[R110.8][R110.9] lo auxiliar y justificado no es fuera de alcance; se leen sus archivos y su peso', async () => {
    const { d, seen } = decider('{"ok":true,"summary":"s","outOfScope":"Añadió una dependencia","outOfScopeFiles":["package.json"],"outOfScopeHeavy":true}');
    const v = await d.supervise(review(), new AbortController().signal);
    expect(seen[0]!.prompt).toContain('No lo es un archivo auxiliar que lo pedido necesita y que el paso justifica');
    expect(v).toMatchObject({ outOfScope: 'Añadió una dependencia', outOfScopeFiles: ['package.json'], outOfScopeHeavy: true });
  });

  it('[R110.10][R110.11] dice si trabajó en un espacio aislado y le pasa lo de los pasos anteriores', async () => {
    const { d, seen } = decider('{"ok":true,"summary":"s"}');
    await d.supervise(review({ evidence: { ...EVIDENCE, isolated: true }, previous: ['Pruebas: ejecutó las pruebas, 12/12'] }), new AbortController().signal);
    expect(seen[0]!.prompt).toContain('El paso trabajó en el espacio aislado de su rama');
    expect(seen[0]!.prompt).toContain('Lo que hicieron los pasos anteriores (notas del Supervisor):\n- Pruebas: ejecutó las pruebas, 12/12');
    expect(seen[0]!.prompt).toContain('contrástalo con «Lo que hicieron los pasos anteriores»');
  });
});

it('[R139.1] confirmación compacta de Codex sin aceptar afirmaciones sin línea', async () => {
  const { d, seen } = decider('{"confirmed":[{"text":"Falta A","where":"a.ts"}]}', true);
  const v = await d.confirm({ step: 'A', claims: [{ text: 'Falta A', evidence: '' }] }, new AbortController().signal);
  expect(v.confirmed).toEqual([]);
  expect(seen[0]?.options).toMatchObject({ compactRead: true, allowedTools: [], maxTurns: CONFIRM_TURNS });
  expect(seen[0]?.prompt).toContain('Agrupa lecturas');
});
