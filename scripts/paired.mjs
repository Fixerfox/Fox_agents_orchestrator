import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

export const model = 'gpt-6.3-astra';
export function totals(usage) {
  const values = Object.values(usage);
  assert.ok(values.length);
  const sum = key => values.reduce((n, item) => n + (item[key] ?? 0), 0);
  const input = sum('inputTokens'), cache = sum('cachedTokens'), output = sum('outputTokens');
  assert.ok(input > 0 && cache >= 0 && cache <= input && output >= 0);
  return { input, cache, output, gross: input + output, net: input - cache + output };
}

export function pairs(relocation = false) {
  if (relocation) return [1,2,3].map(iteration => ({id:'move',iteration,
    modes:iteration % 2 ? ['chat','solo'] : ['solo','chat'] }));
  return Array.from({ length: 6 }, (_, index) => {
    const n = Math.floor(index / 2);
    return { id: index % 2 ? 'wfa' : 'ob' + n, iteration: n + 1,
      modes: (n + index) % 2 ? ['chat', 'solo'] : ['solo', 'chat'] };
  }).concat([1,2,3].map(iteration => ({ id:'schema', iteration,
    modes: iteration % 2 ? ['solo','chat'] : ['chat','solo'] })));
}

export async function solo(cwd, prompt) {
  const outfile = resolve('out', randomUUID() + '.cjs');
  await build({ stdin: { resolveDir: process.cwd(), contents: `
    import { askOnce, codexQuery } from '@orquestador/claude';
    import { defaultSettings, normalizeSettings } from '@orquestador/core';
    module.exports = (cwd,prompt,defaultModel) => askOnce({
      settings:normalizeSettings({...defaultSettings(),engine:'codex',defaultModel}),
      query:codexQuery, cwd, system:'Follow the requested output format. Use only the supplied data.', prompt
    });
  ` }, bundle:true, platform:'node', format:'cjs', outfile, external:['@anthropic-ai/claude-agent-sdk'] });
  try {
    const run = (await import(pathToFileURL(outfile).href)).default;
    const start = Date.now();
    const result = await run(cwd, prompt, model);
    return { text: result.text, ms: Date.now()-start, status:'completed', calls:1, rounds:0,
      agents:[], decisions:0, usage:{solo:result.usage} };
  } finally { await unlink(outfile); }
}

export function stopInfo(state, chat) {
  const active = ['running','planning'].includes(chat.status);
  const pending = (state.pending ?? []).map(q => ['question','gate','unfinished','conflict'].includes(q.kind) ? q.kind : 'question');
  return {
    status: active ? (pending.length ? 'question' : 'timeout') : chat.status,
    pending, anticipated: chat.rounds.filter(r => r.anticipated).length,
    contractErrors: chat.rounds.flatMap(r => r.records.filter(e => e.data?.contractErrors).map(e => e.taskId)),
  };
}

async function team(call, goal) {
  const api = async (method, payload) => {
    const response = await call('call_api', { method, payload });
    assert.ok(response.ok);
    return response.value;
  };
  const allowed = [];
  for (const [name, description] of [
    ['Analysis','Analyze evidence, dependencies and applicable policies'],
    ['Calculation','Compute numerical indicators and check arithmetic'],
    ['Integration','Compile structured outputs and CSV reports'],
    ['Review','Independently verify completeness, calculations and formatting'],
  ]) {
    const { id } = await call('create_agent', { name, description, instructions:description +
      '. Work only from supplied data. No tools or files.', model });
    const agent = (await api('listAgents')).find(a => a.id === id);
    await api('saveAgent', { ...agent, permissions:'readonly' });
    allowed.push(id);
  }
  const start = Date.now();
  let state = await call('team_start', { goal, allowed, mode:'auto', profile:'custom', simpleModel:model,
    complexModel:model, parallel:2, rounds:5 });
  while (['planning','running'].includes(state.status) && !state.pending?.length && Date.now()-start < 900000)
    state = await call('team_wait', { timeoutMs:20000 });
  const ms = Date.now()-start;
  const { chat } = await api('studio', { action:'team' });
  if (['approval','planning','running','question'].includes(state.status)) await call('team_control', { action:'cancel' });
  const agents = chat.rounds.flatMap(r => r.tasks.map(t => [t.agentId,t.profile?.model]));
  assert.ok(agents.every(([,m]) => m === model));
  const decisions = chat.coordination?.decisions ?? 0;
  const calls = decisions + chat.rounds.flatMap(r => r.records.filter(e => e.kind === 'usage')).length;
  return { text: chat.messages.at(-1)?.text ?? '', ms, ...stopInfo(state,chat), calls, rounds:chat.rounds.length,
    agents, decisions, usage:chat.usage };
}

export async function runPair(call, cwd, [dir, id, iteration, mode]) {
  if (id === 'distributed') return (await import('./distributed.mjs')).runDistributed(call,cwd,dir,Number(iteration),mode);
  assert.ok(pairs(id === 'move').some(p => p.id === id && p.iteration === Number(iteration) && p.modes.includes(mode)));
  const prompt = await readFile(join(dir, id+'.txt'), 'utf8');
  const hash = createHash('sha256').update(prompt).digest('hex');
  const result = mode === 'solo' ? await solo(cwd, prompt) : await team(call, prompt);
  const data = { id, iteration, mode, hash, model, ...result, ...totals(result.usage) };
  await writeFile(join(dir, [id,iteration,mode].join('-')+'.json'), JSON.stringify(data,null,2), { flag:'wx' });
  console.log(id, iteration, mode, data.status, data.ms, data.gross, data.net, data.calls);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  for (const { id, iteration, modes } of pairs(process.argv.includes('--relocation'))) {
    for (const mode of modes) {
      const file = join(dir, [id,iteration,mode].join('-')+'.json');
      const prior = await readFile(file,'utf8').catch(e => { if (e.code !== 'ENOENT') throw e; });
      if (prior) {
        const previous = JSON.parse(prior);
        assert.equal(previous.model, model);
        assert.equal(previous.hash, createHash('sha256').update(await readFile(join(dir,id+'.txt'))).digest('hex'));
        continue;
      }
      const child = spawnSync(process.execPath,['scripts/test-studio-mcp.mjs','--paired',dir,id,String(iteration),mode],
        { stdio:'inherit',windowsHide:true });
      if (child.status !== 0) process.exit(1);
    }
  }
}
