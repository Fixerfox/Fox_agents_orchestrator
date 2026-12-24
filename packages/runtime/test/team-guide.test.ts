import { afterEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultSettings, memoryEngine, MockAgent, MockDecider, newAgent } from '@orquestador/core';
import { ProjectStore, libraryReaderOf } from '@orquestador/store';
import { RunService, RunSnapshots, TeamSession, createEngineOrchestrator, snapshotLibrary } from '../src';
import { portsOf } from './ports';

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

it.each([false, true])('[R133.4][R133.5] intervención por tarea en el motor real con ramas paralelas. Cancelación %s', async cancel => {
  const dir = await fs.mkdtemp(join(tmpdir(), 'orq-guide-'));
  dirs.push(dir);
  const store = await ProjectStore.create(dir, { name: 'Proyecto' });
  const ids = ['arte','sonido'];
  for (const id of ids) await store.agents.save({ ...newAgent(id,id), permissions: 'readonly', instructions: 'Trabaja' });
  let release!: () => void;
  const waitFor = new Promise<void>(resolve => { release = resolve; });
  const mock = new MockAgent({ arte: { output: 'Boceto original', waitFor }, sonido: { output: 'Melodía', waitFor } });
  const snapshots = new RunSnapshots();
  const library = snapshotLibrary(libraryReaderOf(store), snapshots);
  const orch = createEngineOrchestrator({ library, settings: () => ({ ...defaultSettings(), engine: 'mem' as never }) },
    [memoryEngine('mem', { adapter: mock, decider: new MockDecider() })]);
  const runs = new RunService(portsOf(store), orch, () => ({}), snapshots);
  const plans = [
    { action: 'work', tasks: ids.map(agentId => ({ agentId, task: 'Trabaja' })), message: 'En paralelo' },
    { action: 'finish', message: 'Hecho' },
  ];
  const chat = new TeamSession({
    runs, context: async () => '', save: async () => undefined,
    agents: async () => ids.map(id => ({ id, name: id, skills: [], description: id, permission: 'readonly' })),
    decide: async () => ({ proposal: plans.shift(), tokens: 10 }),
  }, 'chat-test', 'Componer', { allowed: ids, mode: 'auto', depth: 1, parallel: 2, rounds: 1, tokens: 30000 });
  chat.start();
  try {
    await vi.waitFor(() => expect(mock.calls, JSON.stringify(chat.chat.messages)).toHaveLength(2));
    const run = chat.chat.rounds[0]!.runId!;
    await expect(chat.guide('otro', run, 't1', 'Cambio')).rejects.toThrow();
    await expect(chat.guide('chat-test', 'otra', 't1', 'Cambio')).rejects.toThrow();
    await expect(chat.guide('chat-test', run, 't3', 'Cambio')).rejects.toThrow();
    await expect(chat.guide('chat-test', run, 't1', 'sk-' + 'a'.repeat(36))).rejects.toThrow();
    chat.control('pause');
    for (const text of ['Usa cobre','Fondo mate','Aumenta el contraste']) await chat.guide('chat-test', run, 't1', text);
    await expect(chat.guide('chat-test', run, 't1', 'Otra')).rejects.toThrow();
    expect((await chat.view()).chat.rounds[0]?.guidance?.[0]?.status).toBe('pending');
    chat.control(cancel ? 'cancel' : 'resume');
    release();
    await runs.settled(run);
    await vi.waitFor(() => expect(chat.chat.status).toBe(cancel ? 'cancelled' : 'completed'));
    const saved = (await chat.view()).chat;
    const notes = saved.rounds[0]?.guidance;
    expect(notes?.map(n => n.status)).toEqual(Array(3).fill(cancel ? 'unsent' : 'sent'));
    expect(mock.callsOf('sonido')).toHaveLength(1);
    expect(mock.callsOf('arte')).toHaveLength(cancel ? 1 : 2);
    expect(JSON.stringify(mock.callsOf('sonido'))).not.toContain('Usa cobre');
    expect(JSON.stringify(saved.messages)).not.toContain('Usa cobre');
    if (!cancel) {
      expect(mock.callsOf('arte')[1]?.input.text).toMatch(/Boceto original[\s\S]+Usa cobre[\s\S]+Fondo mate/);
      expect(notes?.[0]?.seq).toBeGreaterThan(0);
    }
    await expect(chat.guide('chat-test', run, 't1', 'Tarde')).rejects.toThrow();
  } finally { release(); if (chat.active) chat.control('cancel'); }
}, 15000);
