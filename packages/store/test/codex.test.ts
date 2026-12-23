import { expect, it } from 'vitest';
import { analyzeImport } from '@orquestador/core';
import { parseAgentToml } from '../src';

it('[R113.5] revisa agentes Codex sin activar servidores del TOML', () => {
  const agent = `name = "revisor"
description = "Revisa"
model = "gpt-5.4"
model_reasoning_effort = "high"
sandbox_mode = "read-only"
developer_instructions = """Busca errores
y explica cómo reproducirlos."""
[mcp_servers.extra]
command = "nunca"`;
  const plan = analyzeImport({ files: [{ path: '.codex/agents/revisor.toml', data: new TextEncoder().encode(agent) }] }, { agentIds: new Set(), skillIds: new Set() }, parseAgentToml);
  expect(plan.report.items).toHaveLength(1);
  const item = [...plan.agents.values()][0]!.agent;
  expect(item).toMatchObject({ name: 'revisor', reasoning: 'high', model: 'gpt-5.4', permissions: 'readonly', instructions: 'Busca errores\ny explica cómo reproducirlos.' });
  expect(item.mcpIds).toBeUndefined();
});
