// Escenarios locales sin credenciales ni proveedor. El JSON de Vitest contiene estado y duración por caso.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const suites = [
  'packages/core/test/chat-schedule.test.ts',
  'packages/core/test/team.test.ts',
  'packages/core/test/recall.test.ts',
  'packages/store/test/recall.test.ts',
  'packages/core/test/isolation.test.ts',
  'packages/runtime/test/team.test.ts',
  'packages/runtime/test/private-comparison.test.ts',
  'apps/desktop/test/team-thread.test.ts',
  'apps/desktop/test/communication.test.ts',
  'apps/desktop/test/test-mcp.test.ts',
  'apps/desktop/test/web-benchmark.test.ts',
  'apps/desktop/test/order-benchmark.test.ts',
];

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync('out',{ recursive:true });
  const result = spawnSync(process.execPath,['node_modules/vitest/vitest.mjs','run',...suites,
    '--reporter=default','--reporter=json','--outputFile.json=out/orchestration-bank.json'],{ stdio:'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
