import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { newAgent, newContext, newSkill, type TeamChat } from '@orquestador/core';
import { projectKey, ProjectStore, Studio } from '../src';

let root: string;
let studio: Studio;
let project: ProjectStore;
let global: ProjectStore;
const agent = { ...newAgent('design','Diseño'), instructions: 'Diseña' };
beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), 'workspace-'));
  studio = new Studio(join(root,'app'));
  global = await studio.global();
  await global.saveAgent(agent);
  project = await ProjectStore.create(join(root,'project'), { name: 'Juego' });
  await studio.configure(project);
});
afterEach(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5 }));

it('[R115.1] una variante prevalece sin editar el original y las skills resuelven su origen', async () => {
  expect((await project.listAgents())[0]?.name).toBe('Diseño');
  await project.saveAgent({ ...agent, name: 'Variante' });
  expect((await project.listAgents()).map(a => a.name)).toEqual(['Variante']);
  expect((await global.agents.load('design')).name).toBe('Diseño');
  await global.saveSkill({ ...newSkill('test','Test'), description: 'Prueba', body: 'Usa pruebas' });
  expect(await project.skillRoot('test')).toBe(global.paths.root);
  await studio.copy(project, 'skills', 'test', false);
  expect(await project.skillRoot('test')).toBe(project.paths.root);
});

it('[R114.3] [R115.2] fija versiones, aplica roles y aísla el contexto de la biblioteca', async () => {
  const version = await studio.release();
  await global.saveAgent({ ...agent, name: 'Actual' });
  await studio.configure(project, { context: 'Juego', version, roles: [] });
  expect((await project.agents.load(agent.id)).name).toBe('Diseño');
  await project.saveAgent({ ...agent, id: 'local', instructions: 'Modela' });
  await studio.configure(project, { context: 'Juego', version: 0, roles: [['design','local']] });
  expect((await project.runtimeAgents()).find(a => a.id === agent.id)?.instructions).toBe('Juego\n\nModela');
  expect((await global.runtimeAgents())[0]?.instructions).toBe('Diseña');
  expect((await project.agents.load(agent.id)).name).toBe('Actual');
});

it('[R115.3] exige dependencias antes de compartir y protege el destino', async () => {
  const local = { ...agent, id: 'local', skillIds: ['prueba'] };
  await project.saveSkill({ ...newSkill('prueba','Prueba'), description: 'Verifica', body: 'Prueba' });
  await project.saveAgent(local);
  const promote = () => studio.copy(project, 'agents', 'local', true);
  await expect(promote()).rejects.toThrow(/skill/);
  await studio.copy(project,'skills','prueba',true);
  await promote();
  await expect(promote()).rejects.toThrow(/existente/);
});

it('[R117.2] recupera la última conversación solo en su proyecto, sin relanzar tareas', async () => {
  await studio.saveChat(project, { schemaVersion: 1, id: 'chat', goal: 'Diseña', messages: [], status: 'running', tokens: 10, rounds: [], limits: { mode: 'auto', depth: 1, parallel: 1, allowed: ['design'], rounds: 1, tokens: 100 } });
  expect(await studio.lastChat(project)).toMatchObject({ status: 'blocked', goal: 'Diseña' });
  expect(await studio.lastChat(global)).toBeNull();
});

function thread(id: string): TeamChat {
  return {
    schemaVersion: 1, id, goal: 'Continuación', messages: [{ by: 'user', text: 'Una\n  pregunta' }, { by: 'planner', text: 'Respuesta privada' }],
    status: 'completed', tokens: 10, contexts: [['*', 'Contexto privado']], rounds: [],
    limits: { mode: 'guided', depth: 1, parallel: 1, allowed: ['design'], rounds: 1, tokens: 100 },
  };
}
const historyFile = (name: string) => join(root, 'app', 'projects', projectKey(project.paths.root), name);

it('[R126.2] lista por última actividad, conserva el título inicial y restaura la selección sin cambiar las fechas', async () => {
  expect(await studio.listChats(project)).toEqual([]);
  await studio.saveChat(project, thread('one'));
  await studio.saveChat(project, { ...thread('two'), status: 'paused' });
  const past = new Date('2025-01-01T04:05:06.000Z');
  await fs.utimes(historyFile('chat-one.json'), past, past);
  const list = await studio.listChats(project);
  expect(list).toEqual([
    { id: 'two', status: 'blocked', title: 'Una pregunta', updatedAt: expect.any(String) },
    { id: 'one', status: 'completed', title: 'Una pregunta', updatedAt: past.toISOString() },
  ]);
  expect((await studio.lastChat(project))?.id).toBe('two');
  expect((await studio.selectChat(project, 'one')).goal).toBe('Continuación');
  const reopened = new Studio(join(root, 'app'));
  expect((await reopened.lastChat(project))?.id).toBe('one');
  expect(await reopened.listChats(project)).toEqual(list);
  await studio.saveChat(project, { ...thread('one'), status: 'cancelled' });
  expect((await studio.listChats(project))[0]).toMatchObject({ id: 'one', status: 'cancelled' });
  expect((await studio.selectChat(project, 'two')).status).toBe('blocked');
});

it('[R126.3] aísla proyectos y rechaza identificadores ajenos, inválidos o dañados sin perder la selección', async () => {
  const other = await ProjectStore.create(join(root, 'other'), { name: 'Juego' });
  await studio.saveChat(project, thread('local'));
  await studio.saveChat(other, thread('other'));
  await fs.writeFile(historyFile('chat-bad.json'), '{');
  await fs.writeFile(historyFile('chat-wrong.json'), JSON.stringify(thread('local')));
  await fs.writeFile(historyFile('chat-malformed.json'), JSON.stringify({ ...thread('malformed'), messages: [null] }));
  for (const id of ['other', 'missing', '../local', 'wrong', 'malformed', 'bad']) {
    await expect(studio.selectChat(project, id)).rejects.toMatchObject({ code: 'not-found' });
  }
  expect((await studio.lastChat(project))?.id).toBe('local');
  expect((await studio.listChats(project)).map(c => c.id)).toEqual(['local']);
  expect((await studio.listChats(other)).map(c => c.id)).toEqual(['other']);
  await fs.writeFile(historyFile('last.json'), '{');
  expect(await studio.lastChat(project)).toBeNull();
  await studio.selectChat(project, 'local');
  expect((await studio.lastChat(project))?.id).toBe('local');
});

it('[R115.2] conserva los archivos de contexto de la versión elegida', async () => {
  const { value } = await global.addContextFiles('art', [{ path: 'ref.txt', data: Buffer.from('original') }]);
  await global.saveContext({ ...newContext('art','Arte','file'), value });
  const version = await studio.release();
  await studio.configure(project, { context: '', roles: [], version });
  await fs.writeFile(join(global.paths.root,value),'modificado');
  expect(await fs.readFile(join(await project.contextRoot('art'),value),'utf8')).toBe('original');
  await studio.copy(project,'contexts','art',false);
  expect(await fs.readFile(join(project.paths.root,value),'utf8')).toBe('original');
});

it('[R123.2] el contexto personal del proyecto solo llega al destinatario, incluso al reabrir', async () => {
  await project.saveAgent({ ...agent, id: 'dev' });
  await studio.setProjectContext(project, undefined, 'Convención general');
  await studio.setProjectContext(project, 'design', 'Usa centímetros');
  const reopened = await ProjectStore.open(project.paths.root);
  await studio.configure(reopened);
  const agents = await reopened.runtimeAgents();
  expect(agents.every(a => a.instructions.includes('Convención general'))).toBe(true);
  expect(agents.filter(a => a.instructions.includes('Usa centímetros')).map(a => a.id)).toEqual(['design']);
  expect((await global.runtimeAgents())[0]?.instructions).toBe('Diseña');
});

it('[R133.5] recupera intervenciones tras reiniciar y descarta listas dañadas', async () => {
  const note = { id: 'g1', taskId: 't1', text: 'Revisa', status: 'pending' };
  const write = (guidance: unknown) => fs.writeFile(historyFile('chat-guide.json'), JSON.stringify({
    ...thread('guide'), status: 'running', rounds: [{ tasks: [{ id: 't1', dependsOn: [] }], records: [], guidance }],
  }));
  await studio.saveChat(project, thread('guide'));
  await write([note, { ...note, id: 'g2', status: 'sent' }]);
  expect((await studio.selectChat(project, 'guide')).rounds[0]?.guidance?.map(n => n.status)).toEqual(['unsent', 'sent']);
  await write([null]);
  await expect(studio.selectChat(project, 'guide')).rejects.toMatchObject({ code: 'not-found' });
});
