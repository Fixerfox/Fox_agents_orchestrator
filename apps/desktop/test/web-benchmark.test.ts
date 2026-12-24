import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

const { checkTeam, reportOf, retryOf } = await import(pathToFileURL(join(__dirname, '../../../scripts/studio-web.mjs')).href);

function scenario() {
  const round = (agentIds: string[]) => ({
    status: 'succeeded', verification: { status: 'met' },
    tasks: agentIds.map(agentId => ({ agentId, id: agentId, reviewOf: 'integracion', received: JSON.stringify([
      { kind: 'result', taskId: 'diseno', declared: { outputs: { css: 'ficha' } } },
      { kind: 'result', taskId: 'calculo', declared: { outputs: { api: 'total' } } },
    ]) })),
    records: agentIds.map(taskId => ({ taskId, kind: 'result', supervisor: { status: 'reviewed', alerts: [] },
      declared: { outputs: { css: 'ficha', api: 'total', web: 'index.html', veredicto: 'ok' }, issues: [] as string[] } })),
  });
  return { status: 'completed', tokens: 100, usage: { agents: { cachedTokens: 60 }, supervisor: { cachedTokens: 5 } },
    rounds: [round(['diseno','calculo']), round(['integracion']), round(['auditoria'])] };
}

it('[R138.1] [R138.2] rechaza contratos perdidos, selección ajena y discrepancias pendientes', () => {
  const chat = scenario();
  expect(() => checkTeam(chat)).not.toThrow();
  for (const change of [
    (s: typeof chat) => { s.rounds[1]!.tasks[0]!.received = '[]'; },
    (s: typeof chat) => { s.rounds[0]!.tasks[0]!.agentId = 'traduccion'; },
    (s: typeof chat) => { s.rounds[2]!.records[0]!.declared.issues.push('Total incorrecto'); },
    (s: typeof chat) => { s.rounds[2]!.verification.status = 'unmet'; },
  ]) {
    const copy = scenario();
    change(copy);
    expect(() => checkTeam(copy)).toThrow();
  }
});
it('[R138.3] contabiliza la caché una vez e informa de las tres tandas', () => {
  const report = reportOf(scenario(), 7500);
  expect(report).toMatchObject({ ms: 7500, cached: 65, tokens: 100, uncachedAndOutput: 35 });
  expect(report.rounds).toHaveLength(3);
});

it('[R139.2] solo repite una tarea incompleta sin resolver permisos ni omitir la revisión', () => {
  const q = { kind: 'unfinished', questionId: 'q', options: ['Repetir el paso','Seguir igualmente'] };
  const state = { id: 'c', pending: [q] };
  expect(retryOf(state, 0)).toEqual({ chatId: 'c', questionId: 'q', text: 'Repetir el paso' });
  expect(retryOf(state, 1)).toBeUndefined();
  expect(retryOf({ ...state, pending: [{ ...q, kind: 'permission' }] }, 0)).toBeUndefined();
  expect(retryOf({ ...state, pending: [q,q] }, 0)).toBeUndefined();
});

it('[R139.3] separa las pruebas ejecutables de las revisiones en Codex', async () => {
  const { teamInstructions } = await import('../src/main/team-capabilities');
  const { TEAM_PLANNER } = await import('@orquestador/core');
  expect(teamInstructions('claude')).toBe(TEAM_PLANNER);
  expect(teamInstructions('codex')).toContain('Sin shell');
  expect(teamInstructions('codex')).toContain('MCP específico');
  expect(teamInstructions('codex')).toContain('verificación externa');
});

it('[R154.1] [R154.2] reduce las instrucciones solo en conversación sin equipo ni trabajo previo', async () => {
  const { teamInstructions } = await import('../src/main/team-capabilities');
  const full = teamInstructions('codex');
  const turn = { agents: [], tasks: [], previousTasks: [] };
  const brief = teamInstructions('codex', JSON.stringify(turn));
  expect(brief.length).toBeLessThan(full.length / 3);
  expect(brief).toContain('supervisor');
  for (const change of [{ agents: [{}] }, { checkpoint: {} }, { previousTasks: [{}] }, { tasks: [{}] }])
    expect(teamInstructions('codex', JSON.stringify({ ...turn, ...change }))).toBe(full);
});
