import { readFile, mkdir, unlink } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

export async function measure(ask) {
  const { text, ms, usage } = await ask({ system: 'Responde solo OK.', prompt: 'OK' });
  if (text.trim() !== 'OK' || !usage?.inputTokens) throw Error('Referencia sin confirmar');
  const { inputTokens, cachedTokens = 0, outputTokens } = usage;
  return { model: 'codex-default', ms, inputTokens, cachedTokens, outputTokens };
}

export function compare(reference, traces) {
  return traces.filter(t => t.usage?.planner).map(({ label, usage: { planner } }) => ({
    label, ...planner, total: planner.inputTokens + planner.outputTokens,
    inputAboveReference: planner.inputTokens - reference.inputTokens,
  }));
}

async function live() {
  const { build } = await import('esbuild');
  await mkdir('out', { recursive: true });
  const outfile = resolve('out', randomUUID() + '.cjs');
  await build({ stdin: { resolveDir: process.cwd(), contents: `
    import { askOnce, codexQuery } from '@orquestador/claude';
    import { defaultSettings, normalizeSettings } from '@orquestador/core';
    const settings = normalizeSettings({ ...defaultSettings(), engine:'codex', defaultModel:'codex-default' });
    module.exports = args => askOnce({ ...args, query:codexQuery, settings, cwd:process.cwd() });
  ` }, bundle: true, platform: 'node', format: 'cjs', outfile, external: ['@anthropic-ai/claude-agent-sdk'] });
  try { return await measure((await import(pathToFileURL(outfile).href)).default); }
  finally { await unlink(outfile); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const json = async file => JSON.parse(await readFile(file, 'utf8'));
  const [, , mode, base, trace] = process.argv;
  if (mode === '--live') console.log(JSON.stringify(await live()));
  else if (mode === '--compare') console.log(JSON.stringify(compare(await json(base), await json(trace))));
  else throw Error('Usa --live o --compare referencia.json trazas.json');
}
