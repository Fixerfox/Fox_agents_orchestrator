// Evaluación opcional con la sesión real de Codex. Consume tokens [R129.3].
// Ejecutar con node scripts/test-supervisor-codex.mjs --real
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

if (process.argv[2] !== '--real') throw new Error('Usa --real para evaluar con Codex y consumir tokens.');
const outfile = fileURLToPath(new URL('../dist-eval/invoices.cjs', import.meta.url));
await build({
  entryPoints: [fileURLToPath(new URL('./supervisor-eval/invoices.ts', import.meta.url))],
  bundle: true, platform: 'node', format: 'cjs', target: 'node22', outfile,
  external: ['@anthropic-ai/claude-agent-sdk'],
});
const report = await createRequire(import.meta.url)(outfile).evaluateInvoices();
console.log(JSON.stringify(report, null, 2));
if (!report.passed) process.exitCode = 1;
