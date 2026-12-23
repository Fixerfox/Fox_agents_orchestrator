import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { newAgent, newContext, newSkill } from '@orquestador/core';
import { ProjectStore, Studio } from '../src';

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
