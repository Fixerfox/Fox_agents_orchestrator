// @vitest-environment jsdom
import './setup';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TeamPanel } from '../src/shell/TeamPanel';

it('[R120.1] muestra las tandas, permite inspeccionar una tarea y abrir su ejecución', async () => {
  const open = vi.fn();
  render(<TeamPanel agents={[{ id: 'a', name: 'Arte' }]} notify={vi.fn()} onRun={open} call={async () => ({
    projects: [], global: false, chat: {
      schemaVersion: 1, id: 'chat', goal: 'Diseña', status: 'completed', tokens: 43, messages: [],
      limits: { mode: 'auto', parallel: 1, depth: 1, tokens: 500, rounds: 2, allowed: ['a'] },
      rounds: [{ runId: 'uno', status: 'succeeded', tasks: [{ id: 't1', agentId: 'a', depth: 0, dependsOn: [], task: 'Diseña' }], records: [
        { schemaVersion: 1, runId: 'uno', id: 'uno:1', taskId: 't1', seq: 1, attempt: 1, path: [], agentId: 'a', summary: 'Boceto terminado', kind: 'result' },
      ] }],
    },
  })}/>);
  fireEvent.click(await screen.findByText('Arte'));
  expect(screen.getByText(/Boceto terminado/, { selector: "summary" })).toBeTruthy();
  fireEvent.click(screen.getByText('Abrir ejecución'));
  expect(open).toHaveBeenCalledWith('uno');
});
