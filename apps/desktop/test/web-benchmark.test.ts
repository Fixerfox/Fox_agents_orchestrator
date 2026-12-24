import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

const { checkTeam, reportOf } = await import(pathToFileURL(join(__dirname, '../../../scripts/studio-web.mjs')).href);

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
