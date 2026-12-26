import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Boxes, ChevronDown, Folder, FolderOpen, FolderPlus, MessageSquare, Users, X } from 'lucide-react';
import type { RecentView } from '@orquestador/core';
import type { ProjectApi, StudioConfig, StudioRequest, StudioView } from '@orquestador/editor';
import { useOutside } from '../common';
import type { AppModel } from './useApp';
import { StartScreen } from './StartScreen';
import { TeamPanel } from './TeamPanel';
import { useDraftGuard } from './DraftGuard';

type Tab = 'projects' | 'library' | 'team';
export type StudioCall = (request: StudioRequest) => Promise<StudioView | undefined>;
const labels = { projects: 'Proyectos', library: 'Biblioteca y roles', team: 'Chat' };
const kinds = { agents: 'Agente', diagrams: 'Flujo', contexts: 'Contexto', skills: 'Skill', templates: 'Plantilla' };
const engines = { simulated: 'Simulación', codex: 'Codex', claude: 'Claude' };
const reopen = 'orq:reopen-project-chat';
type Destination = StudioRequest | 'create' | 'open' | { recent: string };

export function StudioButtons({ app }: { app: AppModel }) {
  const { studio: tab, setStudio: select } = app;
  const welcome = app.project === undefined;
  // El cambio de proyecto reinicia la vista. Solo guardamos la intención de volver al chat.
  useEffect(() => {
    if (welcome) return;
    try {
      if (sessionStorage.getItem(reopen)) {
        sessionStorage.removeItem(reopen);
        select('team');
      }
    } catch { /* Almacenamiento del navegador desactivado. */ }
  }, [welcome, select]);
  const beforeSwitch = async () => {
    if (welcome) return true;
    if (app.session.getSnapshot().dirty) await app.doc.save();
    return !app.session.getSnapshot().dirty;
  };
  return <>
    {!welcome && <button className="orq-ib" title="Espacio de trabajo" aria-label="Espacio de trabajo" onClick={() => select('projects')}><Boxes size={17} /></button>}
    {welcome && <button className="orq-btn orq-btn--small" title="Chat del orquestador" onClick={() => select('team')}><MessageSquare size={15} /> Chat</button>}
    {tab === 'home' ? <Home app={app} beforeSwitch={beforeSwitch}/> : tab && <StudioPanel api={app.api} tab={tab} select={select} engine={app.config.engine} onOpened={welcome ? app.onOpened : undefined} onRun={id => { select(undefined); app.setRunModal(id); }} beforeSwitch={beforeSwitch} />}
  </>;
}

/** El selector de inicio conserva el editor montado y el trabajo en curso [R126.4]. */
function Home({ app, beforeSwitch }: { app: AppModel; beforeSwitch: () => Promise<boolean> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, fail] = useState('');
  const close = () => app.setStudio(undefined);
  const { confirmSwitch, dialog } = useDraftGuard(app.api, () => app.setStudio('team'));
  useEffect(() => { ref.current?.showModal?.(); }, []);
  return <dialog className="orq-project-home" ref={ref} aria-label="Inicio y proyectos" onCancel={close}>
    {dialog}
    {error && <div role="alert" className="orq-alert">{error}</div>}
    <StartScreen api={app.api} engine={app.config.engine}
      chat={<>
        <button className="orq-btn" onClick={close}>Volver al proyecto</button>
        <button className="orq-btn" onClick={() => app.setStudio('team')}><MessageSquare size={15}/>Chat</button>
      </>}
      onSettings={() => { close(); app.setSection('settings'); }}
      beforeOpen={async () => {
        fail('');
        if (await beforeSwitch()) return confirmSwitch();
        fail('Guarda el diagrama antes de cambiar de proyecto.');
        return false;
      }}
      onOpened={(_, path) => {
        if (path === 'folder') {
          try { sessionStorage.setItem('orq:open-folder-wizard', '1'); } catch { /* Accesible desde Proyecto. */ }
        }
        window.location.reload();
      }}/>
  </dialog>;
}

export function StudioPanel({ api, tab, select, onRun, beforeSwitch, onOpened, engine }: {
  api: ProjectApi; tab: Tab; select: (tab?: Tab) => void; onRun: (id: string) => void; beforeSwitch: () => Promise<boolean>;
  onOpened?: (name: string) => void; engine?: keyof typeof engines;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [view, set] = useState<StudioView>();
  const [error, fail] = useState('');
  const [notice, notify] = useState('');
  const [filter, search] = useState('');
  const [config, change] = useState<StudioConfig>();
  const [recent, list] = useState<RecentView[]>([]);
  const [picking, pick] = useState(false);
  const [switching, setSwitching] = useState(false);
  const { confirmSwitch, dialog } = useDraftGuard(api, () => select('team'));
  const picker = useOutside<HTMLDivElement>(picking, () => pick(false));
  const call = useCallback<StudioCall>(async request => {
    const res = await api.studio(request);
    if (!res.ok) { fail(res.error.message); return; }
    if (request.action === 'context' && request.scope === 'project' && !request.agentId && request.text !== undefined) {
      const context = res.value.contextText;
      if (context !== undefined) {
        change(current => current && { ...current, context });
        set(current => current?.config ? { ...current, config: { ...current.config, context } } : current);
      }
    }
    return res.value;
  }, [api]);
  const refresh = (data: StudioView) => { set(data); change(data.config); };
  useEffect(() => {
    ref.current?.showModal?.();
    void call({ action: 'overview' }).then(v => { if (v) refresh(v); });
    void api.listRecent().then(r => { if (r.ok) list(r.value); });
  }, [api]);
  const switchTo = async (target: Destination) => {
    if (switching) return;
    setSwitching(true);
    pick(false);
    fail('');
    try {
      if (!await beforeSwitch()) return fail('Guarda el diagrama antes de cambiar de proyecto.');
      if (!onOpened && !await confirmSwitch()) return;
      const r = await (target === 'create' ? api.createProject() : target === 'open' ? api.openProject() : 'recent' in target ? api.openRecent({ id: target.recent }) : api.studio(target));
      if (!r.ok) return fail(r.error.message);
      if (!r.value) return;
      if (tab === 'team' && !onOpened) {
        try { sessionStorage.setItem(reopen, '1'); } catch { /* El proyecto sigue accesible. */ }
      }
      const name = 'name' in r.value ? r.value.name : r.value.projects.find(p => p.current)?.name;
      if (!onOpened) window.location.reload();
      else if (name !== undefined) onOpened(name);
      else fail('No se pudo identificar el proyecto seleccionado.');
    } finally { setSwitching(false); }
  };
  const commit = async (request: StudioRequest, success: string) => {
    fail(''); notify('');
    const v = await call(request);
    if (v) { refresh(v); notify(success); }
  };
  const agents = view?.resources?.filter(r => r.kind === 'agents') ?? [];
  const chat = tab === 'team';
  const current = !view?.global && view?.projects.find(p => p.current && !p.global);
  const available = view?.profiles ?? agents;
  const activeEngine = view?.engine ?? engine;
  const choices = view && <ProjectChoices projects={view.projects} recent={recent} onChoose={switchTo}/>;
  return <dialog className={chat ? 'orq-studio is-chat' : 'orq-studio'} ref={ref} aria-label={chat ? 'Chat del orquestador' : 'Espacio de trabajo'} onCancel={e => {
    if (switching || picking) { e.preventDefault(); pick(false); }
    else select();
  }}>
    {dialog}
    {chat ? <header className="orq-chat-head">
      <strong><MessageSquare size={17}/>Chat</strong>
      {current && <>
        <div ref={picker} className="orq-project-picker">
          <button className="orq-btn" aria-label="Cambiar proyecto" aria-expanded={picking} title={current.folder ?? current.name} onClick={() => pick(!picking)} disabled={switching}>
            <Folder size={16}/><span>{current.name}{current.folder && <small>{current.folder}</small>}</span><ChevronDown size={14}/>
          </button>
          {picking && <div className="orq-project-menu">{choices}</div>}
        </div>
        <span className="orq-chat-meta"><BookOpen size={15}/>{view?.config?.context.trim() ? 'Contexto cargado' : 'Sin contexto general'}</span>
        <span className="orq-chat-meta"><Users size={15}/>{available.length} {available.length === 1 ? 'agente' : 'agentes'}</span>
      </>}
      {activeEngine && <span className={'orq-engine is-' + activeEngine}>{engines[activeEngine]}</span>}
      <button className="orq-ib" aria-label="Cerrar chat" disabled={switching} onClick={() => select()}><X size={18}/></button>
    </header> : <header>
      <strong>{view?.projects.find(p => p.current)?.name ?? 'Espacio de trabajo'}</strong>
      <nav>{(Object.keys(labels) as Tab[]).map(t => <button key={t} aria-pressed={tab === t} onClick={() => { select(t); fail(''); notify(''); }}>{labels[t]}</button>)}</nav>
      <button className="orq-ib" aria-label="Cerrar espacio de trabajo" onClick={() => select()}><X size={18}/></button>
    </header>}
    {error && <div role="alert">{error}</div>}
    {notice && <p role="status">{notice}</p>}
    <div className={chat ? 'orq-studio-body orq-studio-chat' : 'orq-studio-body'} inert={switching}>
      {!view ? <p>Cargando…</p> : tab === 'projects' ? <>
        <h2>Proyectos abiertos</h2>
        <div className="orq-studio-actions">
          <button className="orq-btn" onClick={() => void switchTo('create')}>Crear proyecto</button>
          <button className="orq-btn" onClick={() => void switchTo('open')}>Abrir carpeta</button>
          {!view.global && <button className="orq-btn" onClick={() => void switchTo({ action: 'global' })}>Mi biblioteca global</button>}
        </div>
        {view.projects.map(p => <div className="orq-space-row" key={p.id}><strong>{p.global ? 'Biblioteca global' : p.name}</strong><span>{p.folder}</span><span>{p.running} en curso o en cola</span>
          {p.current ? <small>Actual</small> : <button className="orq-btn" onClick={() => void switchTo({ action: 'switch', id: p.id })}>Cambiar</button>}</div>)}
        <h3>Recientes</h3>
        {recent.map(p => <div key={p.id} className="orq-space-row"><strong>{p.name}</strong><span>{p.folder}</span><button className="orq-btn" disabled={p.missing} onClick={() => void switchTo({ recent: p.id })}>Abrir</button></div>)}
      </> : tab === 'library' ? <>
        {view.global ? <>
          <h2>Biblioteca global</h2>
          <p>Usa el diseñador, Agentes y Conocimiento para editar recursos compartidos. Los proyectos sin versión fija reciben los cambios.</p>
          <button className="orq-btn" onClick={() => void commit({ action: 'publish' }, 'Versión publicada.')}>Publicar versión {(view.versions?.at(-1) ?? 0) + 1}</button>
        </> : config && <>
          <h2>Contexto del proyecto</h2>
          <textarea aria-label="Contexto del proyecto" maxLength={12000} value={config.context} placeholder="Objetivos, convenciones y límites que recibirá todo el equipo" onChange={e => change({ ...config, context: e.target.value })}/>
          <label>Biblioteca global <select value={config.version} onChange={e => change({ ...config, version: Number(e.target.value) })}>
            <option value="0">Últimos cambios</option>{view.versions?.map(v => <option key={v} value={v}>Versión {v}</option>)}
          </select></label>
          <h3>Roles del proyecto</h3>
          {agents.filter(a => !a.local).map(a => <div key={a.id} className="orq-space-row"><strong>{a.name}</strong>
            <select aria-label={'Rol ' + a.name} value={new Map(config.roles).get(a.id) ?? ''} onChange={e => {
              const roles = new Map(config.roles);
              if (e.target.value) roles.set(a.id, e.target.value); else roles.delete(a.id);
              change({ ...config, roles: [...roles] });
            }}><option value="">Usar agente global</option>{agents.filter(b => b.id !== a.id).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>)}
          <button className="orq-btn" onClick={() => void commit({ action: 'configure', config }, 'Contexto, roles y versión guardados.')}>Guardar configuración</button>
        </>}
        <h3>Recursos disponibles</h3>
        <input aria-label="Filtrar recursos" placeholder="Buscar recurso…" value={filter} onChange={e => search(e.target.value)}/>
        {view.resources?.filter(r => r.name.toLowerCase().includes(filter.toLowerCase())).map(r => <div className="orq-space-row" key={r.kind + r.id}>
          <strong>{r.name}</strong><span>{kinds[r.kind]} · {view.global || !r.local ? 'Global' : 'Proyecto'}</span>
          {!view.global && <button className="orq-btn" onClick={() => {
            if (r.local && !window.confirm('¿Compartir «' + r.name + '» y su contenido con todos los proyectos?')) return;
            void commit({ action: 'copy', kind: r.kind, id: r.id, global: r.local }, 'Recurso copiado. Vuelve a abrir la ficha para ver los cambios.');
          }}>{r.local ? 'Copiar a global' : 'Crear variante local'}</button>}
        </div>)}
      </> : !current ? <section className="orq-chat-start">
        <h2>Elige un proyecto</h2>
        <p>El chat recuperará su contexto, sus agentes y la última conversación.</p>
        {choices}
      </section> :
        <TeamPanel key={current.id} projectId={current.id} projectName={current.folder ?? current.name} suspended={switching}
          api={api} call={call} agents={available} onRun={onRun} notify={notify} />}
    </div>
  </dialog>;
}

function ProjectChoices({ projects, recent, onChoose }: {
  projects: StudioView['projects']; recent: RecentView[]; onChoose: (choice: Destination) => void;
}) {
  const open = projects.filter(p => !p.global && !p.current);
  const others = recent.filter(r => !projects.some(p => p.recentId === r.id));
  return <div className="orq-project-choices">
    <div className="orq-studio-actions">
      <button className="orq-btn" onClick={() => onChoose('create')}><FolderPlus size={16}/>Crear proyecto</button>
      <button className="orq-btn" onClick={() => onChoose('open')}><FolderOpen size={16}/>Abrir carpeta</button>
    </div>
    {!!open.length && <h3>Proyectos abiertos</h3>}
    {open.map(p => <button key={p.id} onClick={() => onChoose({ action: 'switch', id: p.id })}>
      <Folder size={16}/><span>{p.name}{p.folder && <small>{p.folder}</small>}</span>{p.running > 0 && <small>{p.running} en curso</small>}
    </button>)}
    {!!others.length && <h3>Recientes</h3>}
    {others.map(p => <button key={p.id} disabled={p.missing} onClick={() => onChoose({ recent: p.id })}>
      <Folder size={16}/><span>{p.name}<small>{p.folder}</small></span>{p.missing && <small>No disponible</small>}
    </button>)}
  </div>;
}
