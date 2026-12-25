// node scripts/compare-runs.mjs anterior.json [otras...] -- actual.json [otras...]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function sample(raw) {
  const order = Array.isArray(raw);
  const run = order ? raw.find(x => x.label === 'pedido') : raw;
  const passed = order ? raw.some(x => x.orderCheck === true) : run?.passed === true && run.browser === true;
  const coordinated = run?.rounds?.length && run.rounds.every(r => r.verification?.by === 'planner');
  if (!run?.rounds?.length || (coordinated ? !run.usage?.planner || !run.usage.agents || run.usage.supervisor : !run.usage?.supervisor)) throw Error('Informe sin rondas o uso del supervisor');
  const usage = Object.values(run.usage);
  for (const role of usage) {
    if (![role.inputTokens, role.outputTokens, role.cachedTokens].every(n => Number.isSafeInteger(n) && n >= 0) ||
        role.cachedTokens > role.inputTokens) throw Error('Uso inválido por función');
  }
  const total = u => u.inputTokens + u.outputTokens;
  const sum = fn => usage.reduce((n, u) => n + fn(u), 0);
  const stats = { ms: run.ms, tokens: run.tokens, input: sum(u => u.inputTokens - u.cachedTokens),
    cache: sum(u => u.cachedTokens), output: sum(u => u.outputTokens), supervisor: coordinated ? 0 : total(run.usage.supervisor),
    uncachedAndOutput: sum(u => total(u) - u.cachedTokens),
    planner: run.usage.planner ? total(run.usage.planner) : 0, agents: run.usage.agents ? total(run.usage.agents) : 0,
    interventions: run.interventions?.length ?? 0, rounds: run.rounds.length };
  for (const [key,value] of Object.entries({ corrections:run.assessment?.corrections, repeats:run.assessment?.repeats, resumedAgents:run.assessment?.resumedAgents, decisions:run.coordination?.decisions, resumed:run.coordination?.resumed, retries:run.retries }))
    if (value !== undefined) stats[key] = value;
  if (Object.values(stats).some(n => !Number.isSafeInteger(n) || n < 0) || run.tokens !== sum(total))
    throw Error('Contabilidad incompleta');
  const expected = order ? [['almacen', 'tarifas'], ['calculo'], ['auditoria']] : [['calculo', 'diseno'], ['integracion'], ['auditoria']];
  const stages = run.rounds.map(r => [...r.agents].sort());
  const ok = JSON.stringify(expected) === JSON.stringify(stages) && passed && run.status === 'completed' && run.rounds.every(r => r.status === 'succeeded' &&
    r.verification?.status === 'met' && r.agents?.length && r.reviews?.length === r.agents.length &&
    (!order || new Set(r.reviews.map(item => item[0])).size === r.agents.length) &&
    r.reviews.every(item => {
      const review = order ? item[2] : item;
      return review?.status === (coordinated ? 'coordinated' : 'reviewed') && review.alerts?.length === 0;
    }));
  const external = order ? raw.find(x => typeof x.orderCheck === 'boolean') : run;
  const control = order ? external?.orderCheck : run.browser;
  const detail = !ok && typeof external?.error === 'string' ? external.error.slice(0, 500) : undefined;
  return { order, ok, stats, control, detail };
}

export function compare(before, after) {
  const groups = [before.map(sample), after.map(sample)];
  if (groups.some(group => !group.length) || groups.flat().some(s => s.order !== groups[0][0].order))
    throw Error('Se requieren dos grupos del mismo escenario');
  const reports = groups.map(group => {
    const metrics = {}, mad = {};
    const median = v => (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2;
    for (const k of Object.keys(group[0].stats)) {
      if (group.some(s => s.stats[k] === undefined)) continue;
      const v = group.map(s => s.stats[k]).sort((a, b) => a - b);
      metrics[k] = { min: v[0], median: median(v), max: v.at(-1) };
      mad[k] = v.length === 1 ? null : median(v.map(x => Math.abs(x - metrics[k].median)).sort((a,b) => a-b));
    }
    return { runs: group.map(({ ok, stats, order, control, detail }) => ({
      ok, ...stats, ...(order ? { orderCheck: control } : { browser: control }), ...(detail ? { detail } : {}),
    })), samples: group.length, mad, successRate: group.filter(s => s.ok).length / group.length, quality: group.every(s => s.ok), metrics };
  });
  const [base, current] = reports;
  current.changePercent = {};
  for (const [key, metric] of Object.entries(current.metrics)) {
    const reference = base.metrics[key]?.median;
    current.changePercent[key] = reference ? 100 * (metric.median - reference) / reference : null;
  }
  return reports;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2);
  const split = files.indexOf('--');
  if (split < 1) throw Error('Separa las series con --');
  const load = f => JSON.parse(readFileSync(f, 'utf8'));
  const result = compare(files.slice(0, split).map(load), files.slice(split + 1).map(load));
  console.log(JSON.stringify(result, null, 2));
  if (result.some(group => !group.quality)) process.exitCode = 1;
}
