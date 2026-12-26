import { readFile, mkdir, unlink } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

export async function measure(ask, model = 'codex-default') {
  const { text, ms, usage } = await ask({ system: 'Responde solo OK.', prompt: 'OK' });
  if (text.trim() !== 'OK' || !usage?.inputTokens) throw Error('Referencia sin confirmar');
  const { inputTokens, cachedTokens = 0, outputTokens } = usage;
  return { model, ms, inputTokens, cachedTokens, outputTokens };
}

export function compare(reference, traces) {
  return traces.filter(t => t.usage?.planner).map(({ label, usage: { planner } }) => ({
    label, ...planner, total: planner.inputTokens + planner.outputTokens,
    inputAboveReference: planner.inputTokens - reference.inputTokens,
  }));
}

async function live(model = 'codex-default') {
  const { build } = await import('esbuild');
  await mkdir('out', { recursive: true });
  const outfile = resolve('out', randomUUID() + '.cjs');
  await build({ stdin: { resolveDir: process.cwd(), contents: `
    import { askOnce, codexQuery } from '@orquestador/claude';
    import { defaultSettings, modelsFor, normalizeSettings } from '@orquestador/core';
    module.exports = (args,defaultModel) => {
      if (!modelsFor('codex').some(m=>m.id===defaultModel)) throw Error('Modelo desconocido');
      const settings = normalizeSettings({ ...defaultSettings(), engine:'codex', defaultModel });
      if (settings.defaultModel!==defaultModel) throw Error('Modelo distinto');
      return askOnce({ ...args, query:codexQuery, settings, cwd:process.cwd() });
    };
  ` }, bundle: true, platform: 'node', format: 'cjs', outfile, external: ['@anthropic-ai/claude-agent-sdk'] });
  try {
    const run = (await import(pathToFileURL(outfile).href)).default;
    return await measure(args=>run(args,model),model);
  }
  finally { await unlink(outfile); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const json = async file => JSON.parse(await readFile(file, 'utf8'));
  const [, , mode, base, trace] = process.argv;
  if (mode === '--live') console.log(JSON.stringify(await live(base)));
  else if (mode === '--compare') console.log(JSON.stringify(compare(await json(base), await json(trace))));
  else throw Error('Usa --live [modelo] o --compare referencia.json trazas.json');
}
