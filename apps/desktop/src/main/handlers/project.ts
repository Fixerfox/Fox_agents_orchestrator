import { activeVault } from './state';
import { randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import { basename, join } from 'node:path';
import { summarizeFolder } from '@orquestador/claude';
import { analyzeImport, defaultSettings, folderLabel, type RecentView } from '@orquestador/core';
import { CHANNELS, installSpecKitInto, type ProjectInfo, type SpecKitTarget, type TerminalStartRequest } from '@orquestador/editor';
import { RunService, RunSnapshots, runDefaultsFrom } from '@orquestador/runtime';
import { StoreError, joinProjectIntoWorkFolder, projectKey, readFolder, rootGitignoreState, setRootGitignore, type ProjectStore } from '@orquestador/store';
import { composeRunPorts, createProject, openProject, reviewTokenKey } from '../composition';
import { UNHANDLED, disposeHandlers, mcpVaultKey, mcpVaultPrefix, projectConfigTrusted, projectTrustState, requireStore, type HandlerState } from './state';

/** Documentos guía de la raíz de la carpeta del proyecto que se ofrecen como contexto común [R32.16]. */
const GUIDE_DOCS = ['CLAUDE.md', 'TRABAJO.md', 'AGENTS.md'] as const;
const DOC_MAX = 20_000;
const isDir = async (p: string) => fsp.stat(p).then((s) => s.isDirectory(), () => false);
/** Lee un archivo de texto si existe; lo recorta a `max` caracteres. */
async function readSmall(p: string, max: number): Promise<string | undefined> {
  try {
    const st = await fsp.stat(p);
    if (!st.isFile()) return undefined;
    const text = (await fsp.readFile(p, 'utf8')).replace(/^\uFEFF/, '');
    return text.length > max ? `${text.slice(0, max)}\n…` : text;
  } catch {
    return undefined;
  }
}

export async function setProject(h: HandlerState, root: string, store: ProjectStore): Promise<ProjectInfo> {
  if (h.deps.studio && !h.global) await h.deps.studio.configure(store);
  disposeHandlers(h);
  h.pending = undefined;
  h.settings = (await h.deps.settings?.load()) ?? defaultSettings();
  // Copias de lo que usa cada ejecución, compartidas por el motor y el servicio [R52.1].
  const snapshots = new RunSnapshots();
  // La clave y los secretos MCP que se cargan se ocultan tal cual en los eventos [R90.6].
  const secrets = new Set<string>();
  const remember = <T,>(v: T): T => {
    if (typeof v === 'string' && v) secrets.add(v);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) if (typeof x === 'string' && x) secrets.add(x);
    return v;
  };
  h.runs = new RunService(composeRunPorts(store, { git: () => h.settings.engine !== 'simulated', reviews: { token: async (host) => (await h.deps.mcpVault?.read(reviewTokenKey(host)).catch(() => ({} as Record<string, string>)))?.['token'], ...h.deps.reviewTools } }), h.deps.createOrchestrator({
      store,
      snapshots,
      projectRoot: root,
      settings: () => h.settings,
      apiKey: async () => remember(await activeVault(h)?.read()),
      mcpSecrets: async (id, scope) => remember((await h.deps.mcpVault?.read(mcpVaultKey(root, id, scope))) ?? {}),
      secretValues: () => [...secrets],
      projectConfigTrusted: (dir) => projectConfigTrusted(h, dir),
      ...(h.deps.trustDir ? { checksApprovalsFile: join(h.deps.trustDir, `${projectKey(root)}-checks.json`) } : {}),
    }), () => runDefaultsFrom(h.settings), snapshots);
  h.runs.watch((event, diagram) => h.deps.watchRun?.(event, diagram));
  h.runs.onMemoryProposals((n) => h.deps.memoryProposals?.(n));
  // Las interrumpidas recientes se ofrecen para reanudar; nada se reanuda solo [R74.12].
  const runs = h.runs;
  void runs
    .interruptedRecent()
    .then((list) => h.deps.offerInterrupted?.(list, { resume: (id) => runs.resumeRun(id), dismiss: (id) => runs.dismiss(id) }))
    .catch(() => undefined);
  store.useAppMcp(h.deps.appMcpDir);
  h.store = store;
  h.root = root;
  const name = (await store.info()).name;
  if (!h.global) await h.deps.recents?.touch(root, name).catch(() => undefined); // un fallo al recordar no impide abrir [R28.2]
  return { name };
}

/** El almacén del proyecto como destino de la instalación de Spec Kit [R38.15]. */
export function specKitTarget(store: ProjectStore): SpecKitTarget {
  return {
    skillIds: () => store.listSkillIds(),
    agentIds: async () => (await store.listAgents()).map((a) => a.id),
    saveSkill: (k) => store.saveSkill(k),
    saveSkillFile: (id, path, text) => store.writeSkillFile(id, path, new TextEncoder().encode(text)),
    saveAgent: (a) => store.saveAgent(a),
    getFolders: () => store.getLibraryFolders(),
    saveFolders: async (f) => void (await store.saveLibraryFolders(f)),
  };
}

export async function handleProject(h: HandlerState, channel: string, arg: unknown): Promise<unknown> {
  switch (channel) {
    case CHANNELS.currentProject:
      return h.store ? {
        name: (await h.store.info()).name,
        ...(h.global ? { global: true } : { folder: folderLabel(await h.store.getWorkFolder()) }),
      } : null;
    case CHANNELS.projectTrust: {
      const s = await projectTrustState(h);
      return { items: s.items, decision: s.decision };
    }
    case CHANNELS.setProjectTrust: {
      requireStore(h);
      const s = await projectTrustState(h);
      if (s.items.length > 0) await h.deps.trust?.set(h.root!, s.fingerprint, arg as 'trusted' | 'ignored');
      return null;
    }
    case CHANNELS.createProject: {
      const root = await h.deps.pickFolder('create');
      if (!root) return null;
      const created = await createProject(root, { name: basename(root) || 'Proyecto' });
      // Los proyectos nuevos traen Spec Kit preinstalado (skills y agentes en la carpeta «Spec Kit») [R38.15].
      if (h.deps.preinstallSpecKit) await installSpecKitInto(specKitTarget(created)).catch(() => undefined);
      return setProject(h, root, created);
    }
    case CHANNELS.openProject: {
      const root = await h.deps.pickFolder('open');
      if (!root) return null;
      return setProject(h, root, await openProject(root));
    }
    case CHANNELS.listRecent: {
      const out: RecentView[] = [];
      for (const r of (await h.deps.recents?.list()) ?? []) {
        const missing = !(await fsp.stat(join(r.root, '.orquestador')).then((s) => s.isDirectory(), () => false));
        out.push({ id: r.id, name: r.name, folder: folderLabel(r.root), openedAt: r.openedAt, missing });
      }
      return out;
    }
    case CHANNELS.openRecent: {
      const entry = await h.deps.recents?.find((arg as { id: string }).id);
      if (!entry) throw new StoreError('not-found', 'Ese proyecto ya no está en la lista');
      const gone = new StoreError('not-found', 'La carpeta del proyecto ya no existe o no es un proyecto. Puedes quitarlo de la lista.');
      const store = await openProject(entry.root).catch(() => {
        throw gone;
      });
      return setProject(h, entry.root, store);
    }
    case CHANNELS.forgetRecent:
      return (await h.deps.recents?.forget(arg as string)) ?? false;
    case CHANNELS.closeProject: {
      if (h.team?.active) h.team.control('cancel');
      delete h.team;
      delete h.nextContexts;
      delete h.global;
      h.runs?.cancelAll();
      disposeHandlers(h);
      h.pending = undefined;
      h.runs = undefined;
      h.store = undefined;
      h.root = undefined;
      return null;
    }
    case CHANNELS.terminalStart: {
      if (!h.deps.terminals) throw new StoreError('unavailable', 'La terminal no está disponible');
      const root = h.root;
      if (!root) throw new StoreError('not-found', 'Abre un proyecto para usar la terminal');
      return h.deps.terminals.start(root, arg as TerminalStartRequest); // siempre en la carpeta del proyecto [R30.13]
    }
    case CHANNELS.terminalWrite: {
      const { id, data } = arg as { id: string; data: string };
      return h.deps.terminals?.write(id, data) ?? false;
    }
    case CHANNELS.terminalResize: {
      const { id, cols, rows } = arg as { id: string; cols: number; rows: number };
      return h.deps.terminals?.resize(id, cols, rows) ?? false;
    }
    case CHANNELS.terminalKill:
      return h.deps.terminals?.kill(arg as string) ?? false;
    case CHANNELS.getWorkFolder: {
      const store = requireStore(h);
      const s = await summarizeFolder(await store.getWorkFolder());
      return { name: s.name, files: s.files, ...((await store.separateWorkFolder()) ? { separate: true } : {}) };
    }
    case CHANNELS.joinWorkFolder: {
      const store = requireStore(h);
      const from = h.root!;
      if ((h.runs?.runningCount() ?? 0) + (h.runs?.queued().length ?? 0) > 0) throw new StoreError('unavailable', 'Hay ejecuciones en marcha o en cola: espera a que terminen o cancélalas antes de unir el proyecto');
      const joined = await joinProjectIntoWorkFolder(store);
      // Lo que la app guarda por carpeta pasa a la nueva: secretos MCP y recientes [R96.7].
      await h.deps.mcpVault?.movePrefix(mcpVaultPrefix(from), mcpVaultPrefix(joined.root)).catch(() => undefined);
      const old = (await h.deps.recents?.list().catch(() => []))?.find((r) => r.root === from);
      if (old) await h.deps.recents?.forget(old.id).catch(() => undefined);
      return setProject(h, joined.root, joined.store);
    }
    case CHANNELS.getGitIgnore:
      requireStore(h);
      return rootGitignoreState(h.root!);
    case CHANNELS.setGitIgnore:
      requireStore(h);
      return setRootGitignore(h.root!, arg as 'all' | 'shared');
    case CHANNELS.inspectWorkFolder: {
      const store = requireStore(h);
      const folder = await store.getWorkFolder();
      h.pending = undefined;
      const files = (await isDir(join(folder, '.claude'))) ? (await readFolder(join(folder, '.claude'))).files : [];
      const mcp = await readSmall(join(folder, '.mcp.json'), 200_000);
      if (mcp !== undefined) files.push({ path: '.mcp.json', data: new TextEncoder().encode(mcp) });
      const plan = analyzeImport({ files }, { agentIds: new Set((await store.listAgents()).map((a) => a.id)), skillIds: new Set(await store.listSkillIds()) });
      h.pending = { id: randomUUID(), plan };
      const s = await summarizeFolder(folder);
      const docs: { name: string; text: string }[] = [];
      for (const name of GUIDE_DOCS) {
        const text = await readSmall(join(folder, name), DOC_MAX);
        if (text !== undefined && text.trim() !== '') docs.push({ name, text });
      }
      return { importId: h.pending.id, report: plan.report, folder: { name: s.name, files: s.files }, summary: s.text, docs };
    }
    default:
      return UNHANDLED;
  }
}
