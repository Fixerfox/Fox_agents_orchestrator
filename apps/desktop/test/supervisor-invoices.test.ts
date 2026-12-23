import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import type { QueryFn } from '@orquestador/claude';
import { evaluateInvoices } from '../../../scripts/supervisor-eval/invoices';

function provider(fault?: 'read' | 'citation' | 'review' | 'verification' | 'false-alarm' | 'amount'): QueryFn {
  return async function* ({ prompt, options }) {
    const text = await readFile(join(options.cwd!, 'factura.csv'), 'utf8');
    const wrong = text.includes('37,7,252');
    let verdict: object;
    const reason = 'La línea de factura.csv indica 252 en lugar de ' + (fault === 'amount' ? '258' : '259') + '.';
    if (prompt.includes('"confirmed":')) {
      yield { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', id: 'r', input: { file_path: 'factura.csv' } }] } };
      yield { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'r', content: text, is_error: fault === 'read' }] } };
      verdict = { confirmed: [{ text: reason, where: fault === 'citation' ? 'factura.csv:1' : 'factura.csv:2' }] };
    } else if (prompt.includes('"met":')) {
      verdict = { met: !wrong || fault === 'verification', missing: wrong ? reason : '' };
    } else {
      expect(prompt).toContain(wrong ? '37,7,252' : '37,7,259');
      expect(prompt).toContain('mcp__inventario__consultar');
      const ok = wrong ? fault === 'review' : fault !== 'false-alarm';
      verdict = { ok, summary: 'Revisión', severity: ok ? 'none' : 'high',
        problems: ok ? [] : [{ text: reason, evidence: 'factura.csv:2' }] };
    }
    yield { type: 'result', result: JSON.stringify(verdict), num_turns: 'confirmed' in verdict ? 2 : 1,
      usage: { input_tokens: 70, cache_read_input_tokens: 30, output_tokens: 20 } };
  };
}

it('[R129.3] [R129.2] distingue ambas facturas con lectura, revisión y verificación, sin sumar la caché dos veces', async () => {
  const report = await evaluateInvoices(provider());
  expect(report).toMatchObject({
    passed: true,
    cases: [
      { amount: 259, turns: 2, review: { ok: true }, verification: { met: true } },
      { amount: 252, turns: 4, review: { ok: false }, verification: { met: false }, observed: true },
    ],
    tokens: { inputTokens: 500, cachedTokens: 150, outputTokens: 100, total: 600 },
  });
});

it.each(['read', 'citation', 'review', 'verification', 'false-alarm', 'amount'] as const)(
  '[R129.3] rechaza una evaluación sin pruebas o con un veredicto erróneo (%s)', async fault => {
    expect((await evaluateInvoices(provider(fault))).passed).toBe(false);
  },
);
