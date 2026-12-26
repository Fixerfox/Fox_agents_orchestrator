// @vitest-environment jsdom
import './setup';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { TeamChat } from '@orquestador/core';
import { ChatUsage } from '../src/shell/ChatUsage';
import { TeamPanel } from '../src/shell/TeamPanel';

const first = {
  inputTokens: 100, cachedTokens: 40, outputTokens: 10, resumed: false,
  ms: 310, systemChars: 79, promptChars: 171,
};
const second = { ...first, inputTokens: 80, cachedTokens: 65, outputTokens: 5, resumed: true, ms: 247 };
const coordination = { decisions: 2, resumed: 1, turns: [first, second] };
const usage = {
  planner: { inputTokens: 180, cachedTokens: 105, outputTokens: 15 },
  agents: { inputTokens: 20, cachedTokens: 0, outputTokens: 10 },
};
const current = { usage, coordination, tokens: 225 };
const heading = 'Decisiones de coordinación';

it('[R223.1] [R223.2] abre el consumo del encargo y distingue coordinación, caché y salida sin duplicarlas', async () => {
  const chat: TeamChat = {
    ...current, schemaVersion: 1, id: 'chat', goal: 'Calcula', status: 'completed', rounds: [],
    limits: { mode: 'auto', parallel: 1, depth: 1, rounds: 2, allowed: [] },
    messages: [{ by: 'user', text: 'Primera petición' }, { by: 'planner', text: 'Listo' }, { by: 'user', text: 'Otra' }],
    usageHistory: [{ through: 1, usage: { planner: usage.planner }, tokens: 195 }],
  };
  const call = vi.fn(async () => ({ projects: [], global: false, chat }));
  render(<TeamPanel agents={[]} notify={vi.fn()} onRun={vi.fn()} call={call}/>);
  fireEvent.click(await screen.findByRole('button', { name: /Desglosar consumo/ }));
  const detail = screen.getByText(heading).closest('details')!;
  const before = call.mock.calls.length;
  fireEvent.click(within(detail).getByText(heading));
  const section = within(detail.closest('section')!);
  expect(section.getByText('225 tokens')).toBeTruthy();
  expect(section.getByText('195')).toBeTruthy();
  expect(section.getByText('105 de caché')).toBeTruthy();
  const chart = within(detail).getByRole('group', { name: 'Tokens brutos por decisión' });
  expect(within(chart).getByText('110')).toBeTruthy();
  expect(within(chart).getByText('85')).toBeTruthy();
  const tables = within(detail).getAllByRole('table');
  expect(tables).toHaveLength(2);
  const values = tables.map(table => within(table).getAllByRole('cell').map(cell => Number(cell.textContent)));
  expect(values).toEqual([[100, 40, 60, 10, 110, 70], [80, 65, 15, 5, 85, 20]]);
  expect(values.reduce((sum, row) => sum + row[5]!, 0)).toBe(90);
  expect(tables[0]?.textContent).toContain('310 ms');
  expect(tables[1]?.textContent).toContain('Hilo reanudado');
  expect(call.mock.calls.length).toBe(before);
  const previous = screen.getByText('Sin desglose por decisión').closest('section')!;
  expect(previous.querySelectorAll('table')).toHaveLength(0);
});

it('[R223.2] [R223.4] distingue reanudación sin caché y caché sin reanudación, sin mostrar datos privados', () => {
  const turns = [{ ...first, prompt: 'PRIVADO' }, { ...second, cachedTokens: 0, sessionId: 'PRIVADO' }];
  const { container } = render(<ChatUsage tokens={195} usage={{ planner: { ...usage.planner, cachedTokens: 40 } }}
    coordination={{ ...coordination, turns }}/>);
  fireEvent.click(screen.getByText(heading));
  expect(screen.getByText('Sin reanudación confirmada')).toBeTruthy();
  expect(screen.getByText('Hilo reanudado')).toBeTruthy();
  expect(screen.queryByText(/Desglose parcial/)).toBeNull();
  fireEvent.click(screen.getAllByText('Tamaño de la solicitud')[0]!);
  expect(screen.getAllByText('Instrucciones · 79 unidades UTF-16')).toHaveLength(2);
  expect(screen.getAllByText('Datos enviados · 171 unidades UTF-16')).toHaveLength(2);
  expect(container.innerHTML).not.toContain('PRIVADO');
});

it('[R223.3] conserva el total y distingue datos incompletos, discrepantes, inválidos o ausentes', () => {
  const { rerender } = render(<ChatUsage {...current} coordination={{ ...coordination, turns: [first] }}/>);
  fireEvent.click(screen.getByText(heading));
  expect(screen.getByText(/Desglose parcial/)).toBeTruthy();
  expect(screen.getByText('Medición 1')).toBeTruthy();
  expect(screen.queryByText('Tokens brutos por decisión')).toBeNull();
  rerender(<ChatUsage {...current} coordination={{ ...coordination, turns: [first, { ...second, cachedTokens: 14 }] }}/>);
  expect(screen.getByText(/Desglose parcial/)).toBeTruthy();
  expect(screen.getByText('225 tokens')).toBeTruthy();
  rerender(<ChatUsage {...current} coordination={{ ...coordination, turns: [first, { ...second, cachedTokens: 81 }] }}/>);
  expect(screen.getByText('Decisión 2 · Medición no válida')).toBeTruthy();
  expect(screen.getAllByRole('table')).toHaveLength(1);
  rerender(<ChatUsage {...current} coordination={undefined}/>);
  expect(screen.getByText('Sin desglose por decisión')).toBeTruthy();
  expect(screen.queryByText(heading)).toBeNull();
  rerender(<ChatUsage tokens={0} usage={{}} coordination={{ decisions: 0, resumed: 0 }}/>);
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.getByText('Sin desglose por decisión')).toBeTruthy();
});

it('[R223.5] conserva el foco, el detalle abierto y los encabezados al actualizar una medición', () => {
  const { rerender } = render(<ChatUsage {...current}/>);
  const toggle = screen.getByText(heading);
  toggle.focus();
  fireEvent.click(toggle);
  const sizes = screen.getAllByText('Tamaño de la solicitud')[0]!;
  fireEvent.click(sizes);
  sizes.focus();
  rerender(<ChatUsage {...current} coordination={{ ...coordination, turns: [{ ...first, ms: 460 }, second] }}/>);
  expect(document.activeElement).toBe(sizes);
  expect(sizes.closest('details')?.open).toBe(true);
  expect(toggle.closest('details')?.open).toBe(true);
  const table = within(screen.getByRole('table', { name: /Decisión 1 · 460 ms/ }));
  expect(table.getByRole('columnheader', { name: 'Tokens' })).toBeTruthy();
  expect(table.getByRole('rowheader', { name: 'Entrada total' })).toBeTruthy();
  fireEvent.click(toggle);
  expect(toggle.closest('details')?.open).toBe(false);
});
