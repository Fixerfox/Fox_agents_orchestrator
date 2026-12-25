// Compara proyecciones sin acceder al proveedor. No imprime contenido de las entregas.
import { readFileSync } from 'node:fs';
import { buildSync } from 'esbuild';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';

export function replay(chat, teamDiagram) {
  const totals = { deliveries: 0, raw: 0, previous: 0, compact: 0 };
  for (const round of chat.rounds) {
    const diagram = teamDiagram('eval', 'Evaluación', chat.rounds, round);
    for (const task of round.tasks) {
      if (!task.received || task.received === '[]') continue;
      const records = JSON.parse(task.received);
      const old = records.map(({ id: _id, runId: _run, schemaVersion: _version, ...r }) => ({
        ...r, ...(r.path?.length === 0 ? { path: undefined } : {}),
        ...(r.summary === r.declared?.summary ? { summary: undefined } : {}),
      }));
      const node = diagram.nodes.find(n => n.id === task.id);
      const start = node.task.indexOf('[{', task.task.length);
      if (start < 0) throw Error('Entrega ausente en la proyección.');
      const text = node.task.slice(start);
      const contract = r => [r.taskId, r.agentId, r.kind, r.status, r.declared, r.supervisor?.status,
        r.supervisor?.alerts ?? [], r.supervisor?.messages ?? []];
      if (!isDeepStrictEqual(JSON.parse(text).map(contract), records.map(contract))) throw Error('Cambio de datos en la proyección.');
      totals.deliveries++;
      totals.raw += task.received.length;
      totals.previous += JSON.stringify(old).length;
      totals.compact += text.length;
    }
  }
  return totals;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { outputFiles } = buildSync({ entryPoints: ['packages/core/src/execution/team.ts'], bundle: true,
    write: false, platform: 'node', format: 'esm' });
  const { teamDiagram } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
  for (const file of process.argv.slice(2)) {
    const { chat } = JSON.parse(readFileSync(file, 'utf8'));
    console.log(JSON.stringify(replay(chat, teamDiagram)));
  }
}
