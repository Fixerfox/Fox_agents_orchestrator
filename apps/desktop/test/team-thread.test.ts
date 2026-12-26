import { expect, it } from 'vitest';
import { defaultSettings, normalizeSettings } from '@orquestador/core';
import type { QueryFn } from '@orquestador/claude';
import { plannerThread } from '../src/main/team-thread';

const base = { goal: 'Encargo', limits: {}, agents: [{ id: 'dev' }], messages: [{ by: 'user', text: '[goal]' }],
  context: 'Proyecto', previousTasks: [], tasks: [], verifications: [] };
const next = { ...base, tasks: [{ id: 't1' }], verifications: [{ verification: { status: 'met' } }], records: [{ value: 42 }] };

function fixture(missing = false) {
  const calls: Parameters<QueryFn>[0][] = [];
  const query: QueryFn = async function* (call) {
    calls.push(call);
    if (missing && call.options.resume) throw Error('thread not found');
    yield { type: 'system', subtype: 'init', session_id: 'thread-1' };
    yield { type: 'result', result: '{}', usage: call.options.resume && calls.length === 3 ? { input_tokens: 6102, cache_read_input_tokens: 11030, output_tokens: 1601 }
      : call.options.resume ? { input_tokens: 5902, cache_read_input_tokens: 10630, output_tokens: 1551 }
      : { input_tokens: 2953, cache_read_input_tokens: 3840, output_tokens: 1313 } };
  };
  const settings = normalizeSettings({ ...defaultSettings(), engine: 'codex' });
  const decide = plannerThread();
  return { calls, run: (input: unknown) => decide({ query, settings, system: 'Reglas', apiKey: undefined,
    cwd: '.', prompt: JSON.stringify(input) }) };
}

it('[R170.1] reanuda una sola vez, mantiene registros y contabiliza el turno completo', async () => {
  const { calls, run } = fixture();
  await run(base);
  const reply = await run(next);
  await run(next);
  expect(calls.map(c => c.options.resume)).toEqual([undefined, 'thread-1', undefined]);
  expect(JSON.parse(calls[1]!.prompt)).toMatchObject({ records: next.records, tasks: next.tasks });
  expect(calls[1]!.prompt).not.toContain('Proyecto');
  expect(reply.resumed).toBe(true);
  expect(reply.usage).toMatchObject({ inputTokens: 9739, cachedTokens: 6790, outputTokens: 238 });
});

it('[R170.2] descarta el hilo ante cambios o pérdida de sesión', async () => {
  for (const change of [{ context: 'Otro' }, { agents: [{ id: 'x' }] }, { recovery: {} },
    { messages: [...base.messages,{ by: 'user', text: 'Cambio' }] }]) {
    const { run, calls } = fixture();
    await run(base);
    await run({ ...next, ...change });
    expect(calls[1]!.options.resume).toBeUndefined();
    expect(calls[1]!.prompt).toContain('Encargo');
  }
  const { run, calls } = fixture(true);
  await run(base);
  await run(next);
  expect(calls.map(c => c.options.resume)).toEqual([undefined, 'thread-1', undefined]);
  expect(JSON.parse(calls[2]!.prompt)).toEqual(next);
});

it('[R184.1] [R184.2] conserva dos avances y descuenta el acumulado real sin reutilizar tareas cambiadas', async () => {
  for (const changed of [false,true]) {
    const { run, calls } = fixture();
    await run(base);
    await run(next);
    const third = { ...next, tasks: [{ id: changed ? 'otro' : 't1' }, { id: 't2' }],
      verifications: [...next.verifications, ...next.verifications] };
    const reply = await run(third);
    expect(calls[2]!.options.resume).toBe(changed ? undefined : 'thread-1');
    if (!changed) {
      expect(reply.usage).toMatchObject({ inputTokens: 600, cachedTokens: 400, outputTokens: 50 });
      await run({ ...third, tasks: [...third.tasks, { id: 't3' }], verifications: [...third.verifications,...next.verifications] });
      expect(calls[3]!.options.resume).toBeUndefined();
    }
  }
});

it('[R187.2] no reanuda el hilo ante una incidencia de la entrega pendiente', async () => {
  const { run, calls } = fixture();
  await run(base);
  await run({ ...next, verifications: [{ verification: { by: 'planner', status: 'unverified' }, state: { blockers: [['t1','Error']] } }] });
  expect(calls[1]!.options.resume).toBeUndefined();
});

it('[R216.1] mide las longitudes enviadas y la solicitud completa al perder el hilo', async () => {
  for (const missing of [false,true]) {
    const {calls,run}=fixture(missing);
    const first = await run(base);
    expect(first.requestSize).toEqual({systemChars:6,promptChars:JSON.stringify(base).length,ms:first.ms});
    const reply = await run(next);
    const actual = calls.at(-1)!;
    expect(reply.requestSize).toEqual({systemChars:String(actual.options.systemPrompt).length,promptChars:String(actual.prompt).length,ms:reply.ms});
    expect(reply.requestSize.promptChars===JSON.stringify(next).length).toBe(missing);
  }
});
