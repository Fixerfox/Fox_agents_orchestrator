// @vitest-environment jsdom
import './setup';
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { newAgent, type AgentDefinition, type RunEvent } from '@orquestador/core';
import { MetricsPanel } from '../src/runs/MetricsPanel';
import { SettingsDialog } from '../src/settings/SettingsDialog';
import { AgentCanPart } from '../src/knowledge/AgentParts';
import { createMemoryApi } from '../src/memoryApi';
import { useState } from 'react';

let seq = 0;
const at = (s: number) => new Date(Date.parse('2026-12-12T10:00:00.000Z') + s * 1000).toISOString();
const ev = (s: number, b: object): RunEvent => ({ runId: 'r1', seq: ++seq, ts: at(s), ...b }) as RunEvent;

describe('SPEC-109 · la interfaz', () => {
  it('[R109.2] [R109.3] Rendimiento enseña turnos, contexto por turno, lo escrito en caché y las continuaciones', () => {
    const events = [
      ev(0, { type: 'run.started', diagramId: 'd' }),
      ev(0, { type: 'node.started', nodeId: 'a' }),
      ev(0, { type: 'agent.request', nodeId: 'a', agentId: 'dev', attempt: 1, input: { text: '', files: [] } }),
      ev(5, { type: 'agent.usage', nodeId: 'a', inputTokens: 40_000, outputTokens: 100, cachedTokens: 30_000, cacheWriteTokens: 5_000, turns: 4 }),
      ev(6, { type: 'agent.request', nodeId: 'a', agentId: 'dev', attempt: 2, input: { text: '', files: [] }, continued: true }),
      ev(9, { type: 'agent.usage', nodeId: 'a', inputTokens: 20_000, outputTokens: 100, turns: 2 }),
      ev(10, { type: 'node.finished', nodeId: 'a', status: 'succeeded' }),
      ev(10, { type: 'run.finished', status: 'succeeded' }),
    ];
    render(<MetricsPanel events={events} label={(id) => id} runId="r1" agentName={() => 'Desarrollador'} />);
    expect(screen.getByText(/^6 turnos · contexto medio por turno 10\.000 tokens · escritos en caché 5\.?000 · 1 intentos continuaron su sesión y 0 empezaron de cero$/)).toBeTruthy();
    const row = within(screen.getByRole('region', { name: 'Por agente' })).getByText('Desarrollador').closest('tr')!;
    expect(within(row).getByTitle('10.000 tokens de contexto por turno').textContent).toBe('6');
  });

  it('[R109.15] Ajustes guarda el tope de la salida de los comandos', async () => {
    const api = createMemoryApi([], {});
    render(<SettingsDialog api={api} onSaved={() => undefined} />);
    const page = within(screen.getByRole('region', { name: 'Ajustes' }));
    await page.findByRole('heading', { name: 'Motor de IA' });
    await userEvent.click(within(page.getByRole('navigation', { name: 'Ajustes' })).getByRole('button', { name: /^Ejecución y presupuesto/ }));
    const field = page.getByLabelText('Tope de la salida de los comandos (caracteres)') as HTMLInputElement;
    expect(field.value).toBe('15000');
    await userEvent.clear(field);
    await userEvent.type(field, '6000');
    await waitFor(async () => {
      const s = await api.getSettings();
      expect(s.ok && s.value.commandOutputChars).toBe(6000);
    });
  });

  it('[R109.12] la ficha avisa de las herramientas de archivos de sus MCP y deja mantenerlas', async () => {
    function Host({ mcp }: { mcp: string[] }) {
      const [draft, setDraft] = useState<AgentDefinition>({ ...newAgent('dev', 'Dev'), mcpIds: mcp });
      return <AgentCanPart draft={draft} set={(p) => setDraft((d) => ({ ...d, ...p }) as AgentDefinition)} projectLevel="ask" />;
    }
    const { unmount } = render(<Host mcp={['archivos']} />);
    expect(screen.getByText(/no se le ofrecen: duplican las propias/)).toBeTruthy();
    await userEvent.click(screen.getByRole('switch', { name: 'Mantener las herramientas de archivos de sus MCP' }));
    expect(screen.getByText(/Recibe también las herramientas de archivos/)).toBeTruthy();
    unmount();
    render(<Host mcp={[]} />);
    expect(screen.queryByRole('switch', { name: 'Mantener las herramientas de archivos de sus MCP' })).toBeNull();
  });
});
