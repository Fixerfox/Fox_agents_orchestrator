import { copyContextFiles } from './project-resources';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { agentsOfDiagram, containsSecrets, isSafeId, redactSecrets, redactString, validateDiagram, type Diagram, type KnowledgeExtra, type TeamChat } from '@orquestador/core';
import { StoreError } from './errors';
import { atomicWrite } from './fs-util';
import { projectKey } from './trust';
import { ProjectStore } from './project';
import { skillFilePath } from './fs-guards';

type Kind = 'agents' | 'diagrams' | 'skills' | 'contexts' | 'templates';
const kinds: Kind[] = ['agents','diagrams','skills','contexts','templates'];
const invalid = (message: string) => new StoreError('invalid', message);
export interface SpaceConfig { context: string; version: number; roles: [string, string][] }
type ChatSummary = Pick<TeamChat, 'id' | 'status'> & { title: string; updatedAt: string };

async function read<T>(path: string, fallback: T): Promise<T> {
  try { return JSON.parse(await fs.readFile(path, 'utf8')) as T; }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return fallback; throw e; }
}

/** Un archivo dañado no debe impedir abrir las demás conversaciones del proyecto. */
async function readChat(file: string, id: string): Promise<TeamChat | null> {
  const chat = await read<TeamChat | null>(file, null).catch(e => {
    if (e instanceof SyntaxError) return null;
    throw e;
  });
  if (!chat || chat.schemaVersion !== 1 || chat.id !== id || typeof chat.goal !== 'string'
    || !Array.isArray(chat.limits?.allowed) || !Array.isArray(chat.messages) || !Array.isArray(chat.rounds)
    || !chat.messages.every(m => typeof m?.text === 'string' && (m.by === 'user' || m.by === 'planner'))
    || !chat.rounds.every(r => Array.isArray(r?.tasks) && Array.isArray(r.records) && r.tasks.every(t => isSafeId(t?.id) && Array.isArray(t.dependsOn)))) return null;
  for (const round of chat.rounds) {
    if (round.closedTasks !== undefined && (!Array.isArray(round.closedTasks) || !round.closedTasks.every(id => isSafeId(id)))) return null;
    if (round.guidance === undefined) continue;
    if (!Array.isArray(round.guidance)) return null;
    for (const note of round.guidance) {
      if (!isSafeId(note?.id) || !isSafeId(note.taskId) || typeof note.text !== 'string'
        || !['sent', 'pending', 'unsent'].includes(note.status)) return null;
      if (note.status === 'pending') note.status = 'unsent';
    }
  }
  if (!['completed','cancelled','blocked'].includes(chat.status)) chat.status = 'blocked';
  return chat;
}

async function own(store: ProjectStore, kind: Kind) {
  return kind === 'skills' ? store.localSkills() : store[kind].localIds();
}

async function checkExtra(target: ProjectStore, extra?: KnowledgeExtra) {
  for (const id of extra?.contextIds ?? []) if (!await target.contexts.exists(id)) throw invalid('Falta el contexto global ' + id);
  for (const id of extra?.skillIds ?? []) if (!(await target.listSkillIds()).includes(id)) throw invalid('Falta la skill global ' + id);
  for (const id of extra?.mcpIds ?? []) if (await target.scopeOfMcp(id) !== 'app') throw invalid('Falta el MCP de aplicación ' + id);
}

export async function publishDiagram(target: ProjectStore, diagram: Diagram, template = false) {
  const collection = template ? target.templates : target.diagrams;
  if (await collection.local(diagram.id)) throw invalid('Ya existe ese diagrama en el destino.');
  if (containsSecrets(diagram)) throw invalid('El diagrama contiene posibles secretos.');
  const issue = validateDiagram(diagram)[0];
  if (issue) throw invalid(issue.message);
  for (const id of agentsOfDiagram(diagram)) if (!await target.agents.exists(id)) throw invalid('Falta el agente de destino ' + id);
  await checkExtra(target, diagram.extra);
  for (const node of diagram.nodes) {
    await checkExtra(target, node.extra);
    if (node.subdiagram && !await target.diagrams.exists(node.subdiagram.templateId)) throw invalid('Falta el subdiagrama ' + node.subdiagram.templateId);
  }
  await collection.save(diagram);
}

async function transfer(from: ProjectStore, to: ProjectStore, kind: Kind, id: string) {
  if (!(await own(from, kind)).includes(id) || (await own(to, kind)).includes(id)) throw invalid('Elemento no disponible o ya existente en el destino.');
  if (kind === 'diagrams' || kind === 'templates') return publishDiagram(to, await from[kind].load(id), kind === 'templates');
  if (kind === 'skills') {
    const skill = await from.loadSkill(id);
    const files = await from.skillFiles(id);
    const refs = [];
    for (const file of files) {
      const bytes = await fs.readFile(await skillFilePath(from.paths.skillDir(id), file.path));
      if (containsSecrets(bytes.toString('utf8'))) throw invalid('Una referencia contiene posibles secretos.');
      refs.push({ path: file.path, bytes });
    }
    await to.saveSkill(skill);
    for (const ref of refs) await to.writeSkillFile(id, ref.path, ref.bytes);
    return;
  }
  if (kind === 'agents') {
    const agent = await from.agents.load(id);
    if (containsSecrets(agent)) throw invalid('La ficha contiene posibles secretos.');
    await checkExtra(to, agent);
    await to.saveAgent(agent);
  } else {
    const context = await from.contexts.load(id);
    if (containsSecrets(context)) throw invalid('El contexto contiene posibles secretos.');
    if (context.kind === 'file' && context.value.startsWith('.orquestador/context-files/' + id + '/')) await copyContextFiles(from.paths, to.paths, id);
    await to.saveContext(context);
  }
}

/** Biblioteca editable y versiones inmutables. Las preferencias y conversaciones se aíslan por proyecto. */
export class Studio {
  private library: Promise<ProjectStore> | undefined;
  private readonly chatIndex = new Map<string, { stamp: string; summary: ChatSummary }>();
  constructor(private readonly root: string, private readonly mcp?: string) {}

  global() {
    return this.library ??= (async () => {
      const dir = join(this.root, 'library');
      const store = await ProjectStore.open(dir).catch(e => {
        if (e instanceof StoreError && e.code === 'not-a-project') return ProjectStore.create(dir, { name: 'Mi biblioteca' });
        throw e;
      });
      store.useAppMcp(this.mcp);
      return store;
    })();
  }

  private path(store: ProjectStore, file: string) { return join(this.root, 'projects', projectKey(store.paths.root), file); }
  async versions() { return read<number[]>(join(this.root, 'versions.json'), []); }

  async release() {
    const source = await this.global();
    const versions = await this.versions();
    const version = (versions.at(-1) ?? 0) + 1;
    const dir = join(this.root, 'versions', String(version));
    const tmp = dir + '-' + Date.now();
    const target = await ProjectStore.create(tmp, { name: 'Biblioteca v' + version });
    for (const key of ['agentsDir','contextsDir','skillsDir','diagramsDir','templatesDir'] as const) {
      await fs.cp(source.paths[key], target.paths[key], { recursive: true, filter: async p => !(await fs.lstat(p)).isSymbolicLink() });
    }
    for (const c of await source.listContexts()) {
      if (c.kind === 'file' && c.value.startsWith('.orquestador/context-files/' + c.id + '/')) await copyContextFiles(source.paths, target.paths, c.id);
    }
    await fs.rename(tmp, dir);
    await atomicWrite(join(this.root, 'versions.json'), JSON.stringify([...versions, version]));
    return version;
  }

  async configure(store: ProjectStore, update?: SpaceConfig) {
    const file = this.path(store, 'preferences.json');
    const config = update ?? await read<SpaceConfig>(file, { context: '', roles: [], version: 0 });
    if (containsSecrets(config.context)) throw invalid('El contexto contiene posibles secretos.');
    if (config.version && !(await this.versions()).includes(config.version)) throw invalid('La versión no existe.');
    const source = config.version ? await ProjectStore.open(join(this.root, 'versions', String(config.version))) : await this.global();
    if (store === await this.global()) throw invalid('Abre un proyecto para cambiar su contexto.');
    if (update) for (const [role,id] of config.roles) {
      if (!await source.agents.exists(role) || (!await source.agents.exists(id) && !await store.agents.local(id))) throw invalid('El rol o el agente no existe en la versión elegida.');
    }
    if (update) await atomicWrite(file, JSON.stringify({ schemaVersion: 1, ...config }));
    store.inherit(source);
    store.roles = new Map(config.roles);
    store.baseContext = config.context;
    store.agentContexts = new Map(await read<[string,string][]>(this.path(store, 'agent-contexts.json'), []));
    return { version: config.version, context: config.context, roles: config.roles };
  }

  async setProjectContext(store: ProjectStore, agentId: string | undefined, text: string) {
    if (containsSecrets(text) || text.length > 12000) throw invalid('El contexto contiene posibles secretos o es demasiado largo.');
    if (!agentId) {
      const current = await this.configure(store);
      await this.configure(store, { ...current, context: text });
      return;
    }
    if (!await store.agents.exists(agentId)) throw invalid('Agente no disponible.');
    const next = new Map(store.agentContexts);
    if (text) next.set(agentId, text);
    else next.delete(agentId);
    await atomicWrite(this.path(store, 'agent-contexts.json'), JSON.stringify([...next]));
    store.agentContexts = next;
  }

  async resources(store: ProjectStore) {
    const out = [];
    for (const kind of kinds) {
      const local = new Set(await own(store, kind));
      const items = kind === 'skills' ? await store.listSkills() : await Promise.all((await store[kind].list()).map(id => store[kind].load(id)));
      for (const item of items) out.push({ kind, id: item.id, name: item.name, local: local.has(item.id) });
    }
    return out;
  }

  async copy(store: ProjectStore, kind: Kind, id: string, global: boolean) {
    const library = await this.global();
    if (global) return transfer(store, library, kind, id);
    const { version } = await this.configure(store);
    const source = version ? await ProjectStore.open(join(this.root, 'versions', String(version))) : library;
    return transfer(source, store, kind, id);
  }

  async saveChat(store: ProjectStore, chat: TeamChat) {
    if (!isSafeId(chat.id)) throw invalid('Conversación no válida.');
    const file = this.path(store, 'chat-' + chat.id + '.json');
    const first = await fs.stat(file).then(() => false, () => true);
    await atomicWrite(file, JSON.stringify(redactSecrets(chat)));
    this.chatIndex.delete(file);
    if (first) await atomicWrite(this.path(store, 'last.json'), JSON.stringify(chat.id));
  }

  /** Índice en memoria por archivo. Solo se vuelve a leer un hilo cuando cambia en disco. */
  async listChats(store: ProjectStore): Promise<ChatSummary[]> {
    const dir = this.path(store, '');
    const names = await fs.readdir(dir).catch(e => {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    });
    const result: ChatSummary[] = [];
    for (const name of names) {
      const id = /^chat-(.+)\.json$/.exec(name)?.[1];
      if (!isSafeId(id)) continue;
      const file = join(dir, name);
      const stat = await fs.lstat(file).catch(() => undefined);
      if (!stat?.isFile()) continue;
      const stamp = [stat.ino, stat.ctimeMs, stat.mtimeMs, stat.size].join(':');
      const cached = this.chatIndex.get(file);
      if (cached?.stamp === stamp) {
        result.push({ ...cached.summary });
        continue;
      }
      const chat = await readChat(file, id);
      if (!chat) continue;
      const first = chat.messages.find(m => m.by === 'user')?.text || chat.goal;
      const title = redactString(first).replace(/\s+/gu, ' ').trim().slice(0, 80) || 'Conversación';
      const summary = { id, title, status: chat.status, updatedAt: stat.mtime.toISOString() };
      this.chatIndex.set(file, { stamp, summary });
      result.push({ ...summary });
    }
    return result.sort((a,b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  }

  private async loadChat(store: ProjectStore, id: string) {
    if (!isSafeId(id)) return null;
    const file = this.path(store, 'chat-' + id + '.json');
    const stat = await fs.lstat(file).catch(() => undefined);
    return stat?.isFile() ? readChat(file, id) : null;
  }

  async selectChat(store: ProjectStore, id: string): Promise<TeamChat> {
    const chat = await this.loadChat(store, id);
    if (!chat) throw new StoreError('not-found', 'Conversación no disponible en este proyecto.');
    await atomicWrite(this.path(store, 'last.json'), JSON.stringify(id));
    return chat;
  }

  async lastChat(store: ProjectStore) {
    const id = await read(this.path(store, 'last.json'), '').catch(e => {
      if (e instanceof SyntaxError) return '';
      throw e;
    });
    return this.loadChat(store, id);
  }
}
