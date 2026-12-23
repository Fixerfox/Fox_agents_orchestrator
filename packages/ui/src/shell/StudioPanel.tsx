import { useEffect, useRef, useState } from 'react';
import { Boxes, Network, X } from 'lucide-react';
import type { ProjectApi, StudioConfig, StudioRequest, StudioView } from '@orquestador/editor';
import type { AppModel } from './useApp';
import { TeamPanel } from './TeamPanel';

type Tab = 'projects' | 'library' | 'team';
export type StudioCall = (request: StudioRequest) => Promise<StudioView | undefined>;
const labels = { projects: 'Proyectos', library: 'Biblioteca y roles', team: 'Modo autónomo' };
const kinds = { agents: 'Agente', diagrams: 'Flujo', contexts: 'Contexto', skills: 'Skill', templates: 'Plantilla' };

export function StudioButtons({ app }: { app: AppModel }) {
  const [tab, select] = useState<Tab>();
  return <>
    <button className="orq-ib" title="Espacio de trabajo" aria-label="Espacio de trabajo" onClick={() => select('projects')}><Boxes size={17} /></button>
    <button className="orq-btn orq-btn--small" title="Organiza un equipo desde el chat" onClick={() => select('team')}><Network size={15} /> Modo autónomo</button>
    {tab && <StudioPanel api={app.api} tab={tab} select={select} onRun={id => { select(undefined); app.setRunModal(id); }} beforeSwitch={async () => {
      if (app.session.getSnapshot().dirty) await app.doc.save();
      return !app.session.getSnapshot().dirty;
    }} />}
  </>;
}

export function StudioPanel({ api, tab, select, onRun, beforeSwitch }: {
  api: ProjectApi; tab: Tab; select: (tab?: Tab) => void; onRun: (id: string) => void; beforeSwitch: () => Promise<boolean>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [view, set] = useState<StudioView>();
  const [error, fail] = useState('');
  const [notice, notify] = useState('');
  const [filter, search] = useState('');
  const [config, change] = useState<StudioConfig>();
  const [recent, list] = useState<{ id: string; name: string; folder: string; missing: boolean }[]>([]);
  const call: StudioCall = async request => {
    const res = await api.studio(request);
    if (!res.ok) { fail(res.error.message); return; }
    if (request.action === 'context' && request.scope === 'project' && !request.agentId && request.text !== undefined) {
      const context = res.value.contextText;
      if (context !== undefined) change(current => current && { ...current, context });
    }
    return res.value;
  };
  const refresh = (data: StudioView) => { set(data); change(data.config); };
  useEffect(() => {
    ref.current?.showModal?.();
    void call({ action: 'overview' }).then(v => { if (v) refresh(v); });
    void api.listRecent().then(r => { if (r.ok) list(r.value); });
  }, [api]);
  const switchTo = async (target: StudioRequest | 'create' | 'open' | { recent: string }) => {
    if (!await beforeSwitch()) return fail('Guarda el diagrama antes de cambiar de proyecto.');
    if (!window.confirm('Se mantendrán las ejecuciones en segundo plano. Se cerrarán las terminales y los borradores sin guardar. ¿Continuar?')) return;
    const r = await (target === 'create' ? api.createProject() : target === 'open' ? api.openProject() : 'recent' in target ? api.openRecent({ id: target.recent }) : api.studio(target));
    if (!r.ok) return fail(r.error.message);
    if (r.value) window.location.reload();
  };
  const commit = async (request: StudioRequest, success: string) => {
    fail(''); notify('');
    const v = await call(request);
    if (v) { refresh(v); notify(success); }
  };
  const agents = view?.resources?.filter(r => r.kind === 'agents') ?? [];
  return <dialog className="orq-studio" ref={ref} aria-label="Espacio de trabajo" onCancel={() => select()}>
    <header>
      <strong>{view?.projects.find(p => p.current)?.name ?? 'Espacio de trabajo'}</strong>
      <nav>{(Object.keys(labels) as Tab[]).map(t => <button key={t} aria-pressed={tab === t} onClick={() => { select(t); fail(''); notify(''); }}>{labels[t]}</button>)}</nav>
      <button className="orq-ib" aria-label="Cerrar espacio de trabajo" onClick={() => select()}><X size={18}/></button>
    </header>
    {error && <div role="alert">{error}</div>}
    {notice && <p role="status">{notice}</p>}
    <div className="orq-studio-body">
      {!view ? <p>Cargando…</p> : tab === 'projects' ? <>
        <h2>Proyectos abiertos</h2>
        <div className="orq-studio-actions">
          <button className="orq-btn" onClick={() => void switchTo('create')}>Crear proyecto</button>
          <button className="orq-btn" onClick={() => void switchTo('open')}>Abrir carpeta</button>
          {!view.global && <button className="orq-btn" onClick={() => void switchTo({ action: 'global' })}>Mi biblioteca global</button>}
        </div>
        {view.projects.map(p => <div className="orq-space-row" key={p.id}><strong>{p.name}</strong><span>{p.running} en curso o en cola</span>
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
      </> : view.global ? <p>Elige un proyecto en la pestaña Proyectos para ejecutar el equipo.</p> :
        <TeamPanel api={api} call={call} agents={view.profiles ?? agents} onRun={onRun} notify={notify} />}
    </div>
  </dialog>;
}
