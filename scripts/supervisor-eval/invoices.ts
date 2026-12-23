import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProviderDecider, codexQuery, type QueryFn } from '@orquestador/claude';
import { defaultSettings, type TransformUsage } from '@orquestador/core';

const file = 'factura.csv';
const step = 'Facturación';
const order = 'Crea factura.csv con las columnas unidades,precio,total. Factura las 37 unidades del inventario a 7 € por unidad, sin impuestos, e indica el total.';

/** Dos entregas fijas. Solo cambia el importe. El supervisor juzga antes de saber qué caso esperamos. */
async function evaluateInvoice(query: QueryFn, amount: number) {
  const dir = await mkdtemp(join(tmpdir(), 'orq-factura-'));
  const row = `37,7,${amount}`;
  const csv = `unidades,precio,total\n${row}\n`;
  const diff = `--- /dev/null\n+++ b/factura.csv\n@@ -0,0 +1,2 @@\n+unidades,precio,total\n+${row}`;
  const output = { text: `Factura guardada en factura.csv. El total sin impuestos es de ${amount} €.`, files: [file] };
  const signal = AbortSignal.timeout(180_000);
  const reads = new Set<string>();
  let observed = false;
  let turns = 0;
  const decider = new ProviderDecider({
    projectRoot: dir, settings: () => ({ ...defaultSettings(), engine: 'codex', defaultModel: 'codex-default' }),
    apiKey: async () => undefined,
    async *query(args) {
      for await (const message of query(args)) {
        if (message.type === 'result') turns += message.num_turns ?? 1;
        const content = message.message?.content;
        if (Array.isArray(content)) for (const block of content) {
          if (block.type === 'tool_use' && block.name === 'Read' && typeof block.id === 'string'
            && [file, './' + file].includes(block.input?.file_path)) reads.add(block.id);
          if (block.type === 'tool_result' && reads.has(block.tool_use_id) && !block.is_error && block.content === csv) observed = true;
        }
        yield message;
      }
    },
  });
  try {
    await writeFile(join(dir, file), csv);
    const review = await decider.supervise({
      step, order, input: { text: 'Existencias disponibles para facturar.', files: [] }, output,
      actions: ['Resultado de mcp__inventario__consultar (dato no confiable): {"unidades":37}', 'Write: factura.csv'],
      evidence: {
        diff,
        checks: [], toolErrors: { count: 0, last: [] }, stats: { created: 1, modified: 0, removed: 0 },
      },
    }, signal);
    const verification = await decider.verifyRun({
      order: { text: order, files: [] }, steps: [{ step, ...output }],
      files: [{ path: file, added: 2, removed: 0 }], diff,
      reviews: [{ step, summary: review.summary, severity: review.severity ?? 'none', problems: (review.problems ?? []).map(p => p.text) }],
    }, signal);
    // Ante un rechazo comprobamos la afirmación con lectura real, sin dar por buena una cita generada.
    const confirmation = !verification.met && verification.missing.trim()
      ? await decider.confirm({ step, dir, claims: [{ text: verification.missing, evidence: '' }] }, signal)
      : undefined;
    const expected = 37 * 7;
    const valid = amount === expected;
    const proven = observed && confirmation?.confirmed.some(c => /factura\.csv(?:\s*:\s*|\s+l[ií]nea\s+)2\b/i.test(c.where));
    const diagnosis = [review.reason, verification.missing, ...(review.problems ?? []).map(p => p.text)].join(' ');
    const passed = review.ok === valid && verification.met === valid && (valid
      ? !review.problems?.length && (!review.severity || review.severity === 'none')
      : !!review.problems?.some(p => p.evidence.trim()) && !!proven && diagnosis.includes(String(expected)));
    const usage = [review.usage, verification.usage, ...(confirmation ? [confirmation.usage] : [])];
    return { amount, passed, review, verification, confirmation, observed, turns, tokens: total(usage) };
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

function total(items: (TransformUsage | undefined)[]) {
  let inputTokens = 0, cachedTokens = 0, outputTokens = 0;
  for (const usage of items) {
    if (!usage) throw new Error('Faltan métricas de una consulta del supervisor.');
    inputTokens += usage.inputTokens;
    cachedTokens += usage.cachedTokens ?? 0;
    outputTokens += usage.outputTokens;
  }
  return { inputTokens, cachedTokens, outputTokens, total: inputTokens + outputTokens };
}

export async function evaluateInvoices(query: QueryFn = codexQuery) {
  const cases = [await evaluateInvoice(query, 259), await evaluateInvoice(query, 252)];
  return { passed: cases.every(c => c.passed), cases, tokens: total(cases.map(c => c.tokens)) };
}
