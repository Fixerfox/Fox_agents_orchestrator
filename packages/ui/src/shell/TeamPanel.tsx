import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, BookOpen, Check, ChevronDown, CircleAlert, CircleCheck, CircleDashed, Clock3, GitFork, Layers, MessageSquarePlus, MessagesSquare, Network, Pause, Play, ShieldCheck, SlidersHorizontal, Square, Workflow, X } from 'lucide-react';
import { modelsFor, inheritedRecords, type TeamChat, type TeamLimits, type TeamAgent, type PendingQuestion } from '@orquestador/core';
import { Delivery, ReviewPanel, reviewState } from './ChatDelivery';
import { chatStatusOf, galleryItems, type ProjectApi, type StudioRequest, type StudioView } from '@orquestador/editor';
import { useChatMonitor } from './chatNotice';
import { AgentAvatar, Markdown, RecordList } from '../common';
import { Gallery } from '../runs';
import { RecallPanel } from './RecallPanel';
import { TeamWorkspace, useTeamMap } from './TeamWorkspace';
import { progressText, stages, waitReason } from './teamProgress';
import { ChatUsage } from './ChatUsage';
import { ChatContext, wantsContext } from './ChatContext';
import { chatDrafts, useChatDraft } from './chatDrafts';
import type { StudioCall } from './StudioPanel';
import './dialogue.css';

type Member = Pick<TeamAgent, 'id' | 'name'> & Partial<TeamAgent>;
function serverLabel(agent: Member, id: string) {
  const server = agent.servers?.find(s => s.id === id);
  return server && server.name !== id ? server.name + ' (' + id + ')' : id;
}

const permissions = { readonly: 'Solo lectura', ask: 'Preguntar', auto: 'Automático', full: 'Acceso completo' };
function Identity({ agent }: { agent: Member }) {
  const model = agent.model === 'simulated' ? 'Simulado' : agent.model === 'codex-default' ? 'Codex · predeterminado' : agent.model;
  return <span className="orq-team-identity">
    <AgentAvatar name={agent.name} icon={agent.icon} tone={agent.tone}/>
    <span><strong>{agent.name}</strong>
      {model && <small>{model}{agent.permission && ' · ' + permissions[agent.permission]}</small>}
    </span>
  </span>;
}

const status: Record<string, string> = {
  working: 'Trabajando', tool: 'Usando herramienta', checking: 'Comprobando', reviewing: 'Revisión del supervisor',
  approval: 'Pendiente de aprobación', running: 'En ejecución', paused: 'En pausa', completed: 'Completado',
  cancelled: 'Cancelado', succeeded: 'Completado', failed: 'Fallido', planning: 'Pensando…',
  question: 'Necesita una respuesta', blocked: 'Detenido', interrupted: 'Interrumpido', waiting: 'En espera',
};
const fields = [['parallel', 'En paralelo', 1, 8], ['depth', 'Profundidad', 0, 5], ['rounds', 'Tandas', 1, 8]] as const;
const initialLimits = (agents: Member[]): TeamLimits => ({ mode: 'guided', parallel: 3, depth: 2, rounds: 5, allowed: agents.slice(0, 100).map(a => a.id) });
const compact = 'orq-btn orq-btn--small orq-btn--ghost';

export function TeamPanel({ api, agents, call, onRun, notify, projectId = '', projectName, suspended }: {
  projectId?: string; projectName?: string; suspended?: boolean;
  api?: ProjectApi; agents: Member[]; call: StudioCall; onRun: (id: string) => void; notify: (text: string) => void;
}) {
  const [view, set] = useState<StudioView>();
  const [limits, configure] = useState(() => initialLimits(agents));
  const [context, editContext] = useState<{ initial: string; chatId?: string; clear?: () => void }>();
  const [busy, wait] = useState(false);
  const drafts = chatDrafts(api ?? call);
  const [startNew, chooseNew] = useState(() => drafts.newChats.has(projectId));
  const finished = !!view?.chat && ['completed', 'cancelled', 'blocked'].includes(view.chat.status);
  const fresh = !!view && startNew && (!view.chat || finished);
  const create = (fresh: boolean) => {
    if (fresh) drafts.newChats.add(projectId);
    else drafts.newChats.delete(projectId);
    chooseNew(fresh);
  };
  const [panel, show] = useState<'team' | 'save' | 'history' | 'usage' | 'recall'>();
  const [name, rename] = useState('');
  const seq = useRef(0);
  const thread = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const reading = useRef(0);
  const attachThread = useCallback((element: HTMLDivElement | null) => {
    thread.current = element;
    if (element) element.scrollTop = follow.current ? element.scrollHeight : reading.current;
  }, []);
  const chat = fresh ? undefined : view?.chat;
  const ended = !!chat && finished;
  const active = chat && !ended ? chat : undefined;
  const ready = !!view;
  const empty = ready && !chat;
  const latest = chat?.rounds.at(-1);
  const firstQuestion = view?.pending?.[0]?.questionId;
  const [answers, setAnswers] = useState<Record<string,string>>({});
  const monitor = useChatMonitor();
  const initialFocus = useRef(true);
  useEffect(() => {
    if (busy || fresh || ended || empty || suspended) return;
    return monitor.watch(async () => ({ current: seq.current, result: await call({ action: 'team' }) }), ({ current, result }) => {
      if (current !== seq.current) return;
      if (result) set(result);
      else monitor.report(undefined);
    });
  }, [monitor, fresh, ended, busy, empty, suspended]);
  useEffect(() => {
    if (follow.current && thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [chat?.id, chat?.messages.length, chat?.status, latest?.records.length, latest?.media?.length, firstQuestion, panel, context]);
  const draft = useChatDraft(api ?? call, projectId, chat, ready && !panel && context === undefined && !suspended);
  const { text, write, field } = draft;
  useEffect(() => {
    if (!ready || suspended) return;
    monitor.report(chatStatusOf(chat, view.pending?.length), !panel && !context);
    // Solo al entrar. Una nueva consulta durante la escritura nunca desplaza el foco [R220.3].
    if (!initialFocus.current || panel || context) return;
    initialFocus.current = false;
    if (draft.recovered && !monitor.fromRail) return;
    thread.current?.querySelector<HTMLElement>('[data-chat-request]')?.focus();
  }, [ready, suspended, monitor, chat, view, panel, context, draft.recovered]);

  const send = async (request: StudioRequest) => {
    seq.current++;
    notify('');
    wait(true);
    try {
      const result = await call(request);
      if (!result) return;
      if (request.action === 'save') {
        notify('Flujo guardado en ' + (request.global ? 'la biblioteca global.' : 'el proyecto.'));
        show(undefined);
        return;
      }
      follow.current = true;
      set(result);
      create(false);
      if (request.action === 'reply' && request.questionId && !result.pending?.some(q=>q.questionId===request.questionId)) {
        setAnswers(values => {
          const next = {...values};
          delete next[JSON.stringify([request.chatId,request.questionId])];
          return next;
        });
      }
      if (request.action === 'guide') return true;
      if (request.action === 'selectChat') {
        configure(initialLimits(agents));
        rename('');
        show(undefined);
      }
      if (request.action === 'start' || (request.action === 'reply' && !request.questionId)) {
        draft.clear();
        show(undefined);
        field.current?.focus();
      }
    } finally { wait(false); }
  };
  if (!view) return <p>Recuperando conversación…</p>;
  const openContext = () => {
    show(undefined);
    const initial = wantsContext(text) ? text : '';
    editContext({ initial, chatId: active?.id, clear: initial ? draft.clear : undefined });
  };
  const maxLength = active ? 5000 : 10000;
  const submit = () => {
    if (busy || !text.trim() || text.length > maxLength) return;
    if (wantsContext(text)) return openContext();
    if (!active && limits.tokens !== undefined && (!Number.isInteger(limits.tokens) || limits.tokens < 100 || limits.tokens > 5000000)) {
      show('team');
      notify('Escribe un límite entre 100 y 5.000.000 tokens o deja la casilla vacía.');
      return;
    }
    if (active) void send({ action: 'reply', text, chatId: active.id });
    else void send({ action: 'start', goal: text, limits, ...(chat && { chatId: chat.id }) });
  };
  const placeholder = active?.status === 'approval' ? 'Pide cambios antes de aprobar…'
    : active?.status === 'question' ? 'Responde al orquestador…'
    : active ? 'Añade indicaciones para la siguiente decisión…'
    : chat ? 'Continúa la conversación…' : 'Pregunta o encarga una tarea…';
  const displayLimits = active?.limits ?? limits;
  const members = agents.filter(a => displayLimits.allowed.includes(a.id));
  const currentRounds = chat?.rounds.slice(chat.turnStart ?? 0) ?? [];
  const temporary = currentRounds.some(r => r.tasks.some(t => t.temporary));
  const engine = agents.find(a => a.engine)?.engine;
  const canSave = ended && !temporary && !currentRounds.some(r => r.tasks.some(t => t.after || t.waitFor)) && currentRounds.some(r => r.runId) &&
    currentRounds.every(r => r.status === 'succeeded' && r.verification?.status !== 'unmet');
  const running = active?.status === 'running' || active?.status === 'paused';
  const panelOpen = panel === 'recall' || panel === 'team' || panel === 'history' || (panel === 'save' && canSave) || (panel === 'usage' && !!chat?.usage);
  const runLocked = active?.id !== context?.chatId ? 'El encargo cambió. Vuelve al chat y abre el contexto de nuevo.' :
    running || active?.status === 'planning' ? 'Para cambiar el contexto de este encargo, espera a que el orquestador te pregunte o pida aprobación.' : undefined;
  const canLeave = () => !busy && !active;
  const selectChat = (id: string) => {
    if (chat?.id === id) show(undefined);
    else if (canLeave()) void send({ action: 'selectChat', id });
  };
  const newChat = () => {
    if (!canLeave()) return;
    if (!chat) { show(undefined); return; }
    create(true);
    show(undefined);
    rename('');
    notify('');
    configure(initialLimits(agents));
  };
  const title = chat?.messages.find(m => m.by === 'user')?.text ?? chat?.goal;
  const destination = [projectName, chat ? 'Conversación ' + chat.id : 'Nueva conversación'].filter(Boolean).join(' · ');
  const renderQuestion = (q: PendingQuestion) => {
    if (!chat) return null;
    const task = latest?.tasks.find(t => t.id === q.nodeId);
    const key = JSON.stringify([chat.id,q.questionId]);
    return <Question key={key} question={q} busy={busy} name={task?.temporary?.name ?? task?.profile?.name ?? agents.find(a=>a.id===task?.agentId)?.name ?? q.nodeId}
      text={answers[key] ?? ''} write={value=>setAnswers(values=>({...values,[key]:value}))}
      answer={answer => void send({ action: 'reply', chatId: chat.id, text: answer, questionId: q.questionId })}/>;
  };
  return <section className="orq-dialogue" aria-label="Mensajes del proyecto">
    <div className="orq-thread">
      <header className="orq-thread-switch">
        <button className={compact} aria-expanded={panel === 'history'} disabled={context !== undefined}
          onClick={() => show(panel === 'history' ? undefined : 'history')}><MessagesSquare size={15}/>Conversaciones</button>
        <button className={compact} aria-expanded={panel === 'recall'} disabled={context !== undefined}
          onClick={() => show(panel === 'recall' ? undefined : 'recall')}>Memoria</button>
        <strong title={title}>{title}</strong>
        {draft.hasNewDraft && <small>Borrador en «Nuevo chat»</small>}
        {chat && <button className={compact} disabled={busy || !!active || context !== undefined}
          title={active ? 'Termina o cancela el trabajo para cambiar de conversación.' : undefined} onClick={newChat}>
          <MessageSquarePlus size={15}/>Nuevo chat
        </button>}
      </header>
      <TeamWorkspace key={chat?.id ?? 'new'} chat={chat ?? undefined} api={api} agents={agents} guide={send} busy={busy}
        pending={!!firstQuestion} questions={view.pending} renderQuestion={renderQuestion}>
      <div key={chat?.id ?? 'new'} ref={attachThread} className="orq-thread-scroll" onScroll={e => {
        const scroller = e.currentTarget;
        reading.current = scroller.scrollTop;
        follow.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 60;
      }}>
        {!chat ? <div className="orq-thread-intro">
          <Network size={34} strokeWidth={1.6}/>
          <h2>¿En qué trabajamos?</h2>
          <p>{agents.length ? 'Puedes preguntarme sobre el proyecto o pedirme que reparta el trabajo entre los agentes.' : 'Puedes consultarme sobre el proyecto. Añade agentes en la biblioteca para delegar tareas.'}</p>
          {!text && <div>{['¿Qué sabes del proyecto?', ...(agents.length ? ['¿Qué agentes pueden ayudarme?'] : [])].map(s =>
            <button key={s} className="orq-btn orq-btn--small" onClick={() => { write(s); field.current?.focus(); }}>{s}</button>)}</div>}
        </div> : <div className="orq-thread-feed" role="log" aria-label="Conversación">
          <History chat={chat} api={api} agents={agents} onRun={onRun}/>
          {view.pending?.map(renderQuestion)}
        </div>}
      </div>
      </TeamWorkspace>
      <div className="orq-thread-bottom">
        {context !== undefined ? <div className="orq-thread-context"><ChatContext initial={context.initial} call={call}
          agents={members} runLocked={runLocked} chatId={active?.id}
          close={notice => {
            if (notice) {
              notify(notice);
              context.clear?.();
            }
            editContext(undefined);
          }}/></div> : <>
          {chat && (chat.status === 'blocked' || chat.status === 'cancelled') && <small className="orq-thread-notice">
            El trabajo se detuvo. Escribe para retomarlo sin repetir las tareas anteriores.
          </small>}
          {active?.status === 'approval' && latest?.tasks.some(t => t.temporary) && <small className="orq-thread-notice">
            Revisa las instrucciones de cada especialista temporal antes de aprobar. Solo se usarán en esta tarea.
          </small>}
          {ended && temporary && <small className="orq-thread-notice">Este encargo incluye especialistas temporales y no se puede guardar como flujo.</small>}
          {chat && <div className="orq-thread-state">
            <span aria-live="polite"><Indicator state={chat.status}/>{status[chat.status]}</span>
            {chat.usage ? <button className={compact} aria-expanded={panel === 'usage'}
              aria-label={'Desglosar consumo · ' + chat.tokens.toLocaleString('es') + ' tokens'}
              onClick={() => show(panel === 'usage' ? undefined : 'usage')}>
              {chat.tokens.toLocaleString('es')} tokens <ChevronDown size={14}/>
            </button> : <small>{chat.tokens.toLocaleString('es')} tokens</small>}
            {active && <small>{active.limits.tokens === undefined ? 'Sin límite de tokens' : 'Tope de ' + active.limits.tokens.toLocaleString('es') + ' tokens'}</small>}
            {chat.rounds.length > (chat.turnStart ?? 0) && <small>{chat.rounds.length - (chat.turnStart ?? 0)} / {chat.limits.rounds} tandas</small>}
            <div className="orq-thread-tools">
              {active?.status === 'approval' && <button className="orq-btn orq-btn--primary orq-btn--small" disabled={busy} onClick={() => void send({ action: 'approve' })}><Check size={14}/>Aprobar tanda</button>}
              {running && <button className={compact} disabled={busy} onClick={() => void send({ action: chat.status === 'paused' ? 'resume' : 'pause' })}>
                {chat.status === 'paused' ? <><Play size={14}/>Reanudar</> : <><Pause size={14}/>Pausar</>}</button>}
              {active && <button className={compact} disabled={busy} onClick={() => void send({ action: 'cancel' })}><Square size={13}/>Cancelar</button>}
              {canSave && <button className={compact} aria-expanded={panel === 'save'} onClick={() => show(panel === 'save' ? undefined : 'save')}><Workflow size={15}/>Guardar flujo</button>}
            </div>
          </div>}
          {draft.recovered && <div className="orq-thread-draft">
            <small role="status">Borrador recuperado</small>
            <button type="button" className={compact} onClick={() => { draft.clear(); field.current?.focus(); }}>Descartar borrador</button>
          </div>}
          {draft.recover && <div className="orq-thread-draft">
            <small role="status">Ha cambiado el tipo de mensaje en esta conversación.</small>
            <button type="button" className={compact} onClick={draft.recover}>Recuperar borrador</button>
          </div>}
          {text.length > maxLength && <small role="status">Acorta el borrador a {maxLength} caracteres para enviarlo en este paso.</small>}
          <form className="orq-thread-editor" aria-label={destination} onSubmit={e => { e.preventDefault(); submit(); }}>
            <textarea ref={field} aria-label="Mensaje al orquestador" placeholder={placeholder} rows={2} maxLength={maxLength}
              aria-description={destination}
              onSelect={draft.saveSelection} onBlur={draft.saveSelection}
              required value={text} onChange={e => write(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (!e.repeat) submit();
                }
              }}/>
            <div className="orq-thread-tools">
              <button type="button" className={compact} disabled={busy} onClick={openContext}><BookOpen size={16}/>Contexto</button>
              <button type="button" className={compact} aria-expanded={panel === 'team'} onClick={() => show(panel === 'team' ? undefined : 'team')}><SlidersHorizontal size={16}/>Equipo y permisos</button>
              <button type="submit" className="orq-btn orq-btn--primary" disabled={busy || !text.trim() || text.length > maxLength} title="Intro para enviar · Mayús+Intro para otra línea">
                <ArrowUp size={16}/>{wantsContext(text) ? 'Revisar contexto' : 'Enviar'}
              </button>
            </div>
          </form>
        </>}
      </div>
    </div>
    {panelOpen && <aside className="orq-thread-drawer">
      <header><h3>{panel === 'recall' ? 'Memoria del proyecto' : panel === 'team' ? 'Equipo y permisos' : panel === 'history' ? 'Conversaciones' : panel === 'usage' ? 'Consumo del encargo' : 'Reutilizar como flujo'}</h3>
        <button className="orq-ib" aria-label="Cerrar panel" onClick={() => show(undefined)}><X size={15}/></button>
      </header>
      {panel === 'recall' ? <RecallPanel call={call} current={chat} locked={!!active} selecting={busy} onRun={onRun}
        onChat={selectChat}/> : panel === 'usage' && chat?.usage ? <ChatUsage key={chat.id} coordination={chat.coordination} usage={chat.usage} tokens={chat.tokens} rounds={currentRounds} completed={chat.status === 'completed'}/> :
        panel === 'history' ? <Sessions call={call} current={chat} busy={busy} active={!!active}
          project={projectName ?? projectId} hasDraft={drafts.threadLookup(projectId)} question={!!firstQuestion}
          onSelect={selectChat} onCreate={newChat}/> : panel === 'team' ? <>
        <p>El orquestador elige a quién llamar. Te pedirá aprobación para escribir o tomar decisiones importantes.</p>
        <label className="orq-space-row">Perfil de ejecución
          <select disabled={busy || !!active} value={displayLimits.profile ?? 'balanced'}
            onChange={e => configure({ ...limits, profile: e.target.value as NonNullable<TeamLimits['profile']> })}>
            <option value="economy">Económico</option><option value="balanced">Equilibrado</option>
            <option value="quality">Alta calidad</option><option value="exhaustive">Exhaustivo</option>
            <option value="custom">Personalizado</option>
          </select>
        </label>
        <details><summary>Límites por encargo</summary>
          <div className="orq-studio-actions">{fields.map(([id,label,min,max]) => <label key={id}>{label}<br/>
            <input type="number" min={min} max={max} value={displayLimits[id]} disabled={busy || !!active}
              onChange={e => configure({ ...limits, [id]: Math.min(max, Math.max(min, Math.trunc(Number(e.target.value)))) })}/>
          </label>)}</div>
          <label>Máximo de tokens (opcional)<br/>
            <input type="number" placeholder="Sin límite" min={100} max={5000000} step={1} value={displayLimits.tokens ?? ''}
              disabled={busy || !!active} onChange={e => {
                const next = { ...limits };
                if (e.target.value === '') delete next.tokens;
                else next.tokens = e.target.valueAsNumber;
                configure(next);
              }}/>
          </label>
          <p>Déjalo vacío para trabajar sin límite de tokens. Se seguirá registrando el consumo.</p>
        </details>
        {engine && engine !== 'simulated' && <details><summary>Modelos por dificultad</summary>
          <p>En automático, el orquestador puede elegir entre los modelos del equipo. Las tareas normales conservan el modelo del agente.</p>
          {(['simpleModel', 'complexModel'] as const).map(key => <label className="orq-space-row" key={key}>
            {key === 'simpleModel' ? 'Tareas sencillas' : 'Tareas complejas'}
            <select disabled={busy || !!active} value={displayLimits[key] ?? ''}
              onChange={e => {
                const next = { ...limits };
                if (e.target.value) next[key] = e.target.value;
                else delete next[key];
                configure(next);
              }}>
              <option value="">Automático</option>
              {modelsFor(engine).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>)}
        </details>}
        <h4>Agentes disponibles · {members.length}</h4>
        {!agents.length && <p>Puedes añadir agentes en la biblioteca.</p>}
        {agents.map(a => <label className="orq-space-row" key={a.id}><input type="checkbox" checked={displayLimits.allowed.includes(a.id)}
          disabled={busy || !!active || (members.length >= 100 && !displayLimits.allowed.includes(a.id))}
          onChange={e => configure({ ...limits, allowed: e.target.checked ? [...limits.allowed, a.id] : limits.allowed.filter(id => id !== a.id) })}/>
          <span><Identity agent={a}/>{a.description && <span className="orq-team-description">{a.description}</span>}
            {!!a.mcp?.length && <span className="orq-team-description">MCP habilitados · {a.mcp.map(id => serverLabel(a, id)).join(', ')}</span>}
          </span>
        </label>)}
      </> : <>
        <p>Se guardan las tareas del último encargo. Revisa las instrucciones antes de compartirlas.</p>
        <input value={name} onChange={e => rename(e.target.value)} maxLength={60} placeholder="Nombre del flujo" aria-label="Nombre del flujo"/>
        <div className="orq-studio-actions">{[false,true].map(global => <button className="orq-btn" key={String(global)} disabled={busy || !name.trim()} onClick={() => void send({ action: 'save', name, global })}>{global ? 'Guardar global' : 'Guardar en proyecto'}</button>)}</div>
      </>}
    </aside>}
  </section>;
}
const dateFormat = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });

function Sessions({ call, current, busy, active, onSelect, onCreate, project, hasDraft, question }: {
  call: StudioCall; current?: TeamChat | null; busy: boolean; active: boolean; onSelect: (id: string) => void; onCreate: () => void;
  project: string; hasDraft: (id?: string) => boolean; question: boolean;
}) {
  const [sessions, set] = useState<StudioView['chats']>();
  const [failed, fail] = useState(false);
  const [query, search] = useState('');
  useEffect(() => {
    let alive = true;
    fail(false);
    void call({ action: 'history' }).then(result => {
      if (!alive) return;
      if (result?.chats) set(result.chats);
      else fail(true);
    }, () => { if (alive) fail(true); });
    return () => { alive = false; };
  }, [active, current?.id]);
  const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  const term = normalize(query);
  const newDraft = hasDraft();
  const showNew = newDraft && normalize('Nuevo chat').includes(term);
  const groups = ['Pendientes', 'Borradores', 'Recientes'];
  const rows = (sessions ?? []).filter(s => normalize(s.title).includes(term)).map(session => {
    const selected = current?.id === session.id;
    const state = selected ? (question ? 'question' : current.status) : session.status;
    const draft = hasDraft(session.id);
    const group = ['approval', 'question', 'blocked', 'paused'].includes(state) ? 0 : draft ? 1 : 2;
    return { session, selected, state, draft, group };
  });
  return <section className="orq-session-index" aria-label="Historial de conversaciones">
    {project && <strong className="orq-session-project">Proyecto · {project}</strong>}
    <input autoFocus type="search" aria-label="Buscar conversaciones" placeholder="Buscar por título…" value={query} onChange={e => search(e.target.value)}/>
    {active ? <p>Termina o cancela el trabajo en curso para cambiar de conversación.</p> : !newDraft &&
      <button className="orq-btn orq-btn--small" disabled={busy} onClick={onCreate}><MessageSquarePlus size={15}/>Iniciar otra conversación</button>}
    {failed ? <p role="alert">No se pudo cargar el historial.</p> : !sessions ? <p>Recuperando conversaciones…</p> :
      !sessions.length && !newDraft ? <p>Tus conversaciones se guardarán aquí al enviar el primer mensaje.</p> :
      !rows.length && !showNew && <p role="status">No hay conversaciones con ese título.</p>}
    {groups.map((label, index) => {
      const entries = rows.filter(r => r.group === index);
      const includeNew = index === 1 && showNew;
      if (!entries.length && !includeNew) return null;
      return <section key={label} aria-label={label}>
        <h4>{label} <small>{entries.length + Number(includeNew)}</small></h4>
        <ul className="orq-thread-sessions">
          {includeNew && <li><button aria-current={!current} disabled={busy || active} onClick={onCreate}>
            <strong>Nuevo chat</strong><span>{!current && 'Actual · '}Primer mensaje sin enviar</span>
          </button></li>}
          {entries.map(({ session, selected, state, draft }) => <li key={session.id}>
            <button aria-current={selected} disabled={busy || (active && !selected)} onClick={() => onSelect(session.id)}>
              <strong>{session.title}</strong>
              <span><Indicator state={state}/>{selected && 'Actual · '}{status[state]}{draft && <b>Borrador</b>}</span>
              <time dateTime={session.updatedAt}>{dateFormat.format(new Date(session.updatedAt))}</time>
            </button>
            <details><summary aria-label={'Identificador de ' + session.title}>ID</summary><code>{session.id}</code></details>
          </li>)}
        </ul>
      </section>;
    })}
  </section>;
}

function Question({ question, busy, name, answer, text, write }: {
  question: PendingQuestion; busy: boolean; name: string; answer: (text: string) => void; text: string; write(value:string): void;
}) {
  return <section className="orq-team-msg">
    <strong>{name} necesita tu respuesta</strong>
    <p>{question.text}</p>
    <div className="orq-thread-tools">{question.options?.map(o => <button key={o} className="orq-btn orq-btn--small" disabled={busy} onClick={() => write(o)}>{o}</button>)}</div>
    <form className="orq-thread-tools" onSubmit={e => { e.preventDefault(); if (!busy && text.trim()) answer(text); }}>
      <input data-chat-request aria-label={'Respuesta para ' + name} placeholder={'Responder a ' + name} value={text} onChange={e => write(e.target.value)} maxLength={5000}/>
      <button className="orq-btn orq-btn--small" disabled={busy || !text.trim()}>Responder al agente</button>
    </form>
  </section>;
}

function Indicator({ state }: { state: string }) {
  if (state === 'completed' || state === 'succeeded') return <CircleCheck size={15} color="var(--pos)"/>;
  if (['blocked','failed','cancelled','interrupted','unmet','skipped'].includes(state)) return <CircleAlert size={15} color="var(--neg)"/>;
  if (['approval','paused','waiting','question','queued','unknown'].includes(state)) return <Clock3 size={15} color="var(--accent)"/>;
  return <CircleDashed size={15} color="var(--accent)" className="orq-thread-spinner"/>;
}

interface HistoryProps { api?: ProjectApi; chat: TeamChat; agents: Member[]; onRun: (id: string) => void }

function History(props: HistoryProps) {
  const { chat } = props;
  const references = new Map<number, number>();
  const previous = new Map(chat.usageHistory?.map(entry => [entry.through, entry]));
  const catalog = new Map(props.agents.map(a => [a.id, a.name]));
  const names = new Map(chat.rounds.flatMap(w => w.tasks.map(t => [t.id, t.temporary?.name ?? t.profile?.name ?? catalog.get(t.agentId) ?? t.agentId] as const)));
  chat.messages.forEach((m, i) => { if (m.round !== undefined) references.set(m.round, i); });
  return <>
    {chat.messages.map((m, i) => <Fragment key={i}>
      {m.by === 'user' ? <p className="orq-thread-user" aria-label="Tú">{m.text}</p> : <section className="orq-thread-reply"
        {...(i === chat.messages.length - 1 && (chat.status === 'blocked' || chat.status === 'question') &&
          { tabIndex: -1, 'data-chat-request': true, 'aria-label': chat.status === 'blocked' ? 'Motivo del bloqueo' : 'Pregunta del orquestador' })}>
        <strong><Network size={16}/> Orquestador</strong>
        <Markdown text={m.text}/>
      </section>}
      {m.round !== undefined && references.get(m.round) === i && chat.rounds[m.round] && <Wave index={m.round} names={names} {...props}/>}
      {previous.has(i) && <details className="orq-chat-previous"><summary>Consumo del encargo · {previous.get(i)!.tokens.toLocaleString('es')} tokens</summary>
        <ChatUsage {...previous.get(i)!}/>
      </details>}
    </Fragment>)}
    {/* Conversaciones de antes de SPEC-125, sin vínculo entre mensaje y tanda. */}
    {chat.rounds.map((_, i) => !references.has(i) && <Wave index={i} key={i} names={names} {...props}/>)}
  </>;
}

function Wave({ chat, agents, api, index, onRun, names }: HistoryProps & { index: number; names: Map<string, string> }) {
  const [selected, inspect] = useState('');
  const r = chat.rounds[index]!;
  const { rows, open: showMap } = useTeamMap();
  const steps = rows.filter(row=>row.round === r);
  const verification = r.verification;
  return <section className="orq-thread-wave" aria-label={'Tanda ' + (index + 1)}
    {...(chat.status === 'approval' && index === chat.rounds.length - 1 && { tabIndex: -1, 'data-chat-request': true })}>
    <header>
      <strong><Layers size={15}/>Tanda {index + 1} · {progressText(steps)}</strong>
      {r.runId && <button className={compact} onClick={() => onRun(r.runId!)}>Abrir ejecución</button>}
    </header>
    {r.status === 'approval' && r.tasks.some(t => t.retryOf) && <p className="orq-thread-notice">Comprueba los efectos del intento anterior antes de aprobar la nueva estrategia.</p>}
    <div className="orq-thread-tasks">
      {steps.map(row => {
        const { task:t, records, result, stage:state } = row;
        const member = t.profile ?? agents.find(a => a.id === t.agentId) ?? { id: t.agentId, name: t.agentId };
        const activity = r.activity?.[t.id];
        const open = selected === t.id;
        const tools = [...new Set(records.filter(e => e.kind === 'action').map(e => e.summary))];
        return <article key={t.id} className="orq-team-task" data-open={open}>
          <button aria-expanded={open} onClick={() => inspect(open ? '' : t.id)}>
            <span className="orq-thread-head"><Identity agent={t.temporary ? { ...member, name: t.temporary.name } : member}/><ChevronDown size={16}/></span>
            {t.temporary && <strong>Especialista temporal · Agente base · {member.name}</strong>}
            <span className="orq-thread-step"><Indicator state={state}/>{stages[state]} · {t.id}</span>
            {waitReason(row) && <span className="orq-thread-step">{waitReason(row)}</span>}
            {t.outputTypes && <span>Campos requeridos · {Object.keys(t.outputTypes).join(', ')}</span>}
            {t.resumed && <span>Sesión reanudada</span>}
            {t.followUpKind && <span>{t.followUpKind === 'correction' ? 'Corrección tras una incidencia' : 'Tarea repetida'}</span>}
            {t.reviewOf && <strong>Segunda opinión sobre {names.get(t.reviewOf) ?? t.reviewOf} · {t.reviewOf}</strong>}
            {t.retryOf && <strong>Nueva estrategia tras {t.retryOf}</strong>}
            {t.difficulty && <span>Dificultad · {{ simple: 'Sencilla', normal: 'Normal', complex: 'Compleja' }[t.difficulty]}</span>}
            {t.effort && <span>Esfuerzo · {t.effort}</span>}
            {!!t.waitFor?.length && !waitReason(row) && <span>Recurso compartido · después de {t.waitFor.map(id=>names.get(id) ?? id).join(', ')}</span>}
            {t.writes?.length && <span>Escrituras previstas · {t.writes.join(', ')}</span>}
            {t.evidence && <span>{t.evidence.delivered ? 'Entrega recibida' : 'Sin entrega'} · {t.evidence.files.length} archivos acreditados · {t.evidence.checks.length ? 'Controles superados · ' + t.evidence.checks.join(', ') : 'Sin controles acreditados'}
              {t.evidence.failures.length > 0 && ' · Fallos · ' + t.evidence.failures.join(', ')}{t.evidence.uncertain && ' · Cambios por confirmar'}</span>}
            {t.rationale && <span className="orq-team-description">{t.rationale}</span>}
            {t.parent && <span>Subtarea de {t.parent} · Nivel {t.depth}</span>}
            {t.dependsOn.length > 0 && <span className="orq-thread-step"><GitFork size={14}/>Tras {t.dependsOn.map(id => names.get(id) ?? id).join(' + ')}</span>}
            {t.requiredMcp && <span className="orq-thread-step">MCP solicitado · {serverLabel(member, t.requiredMcp)}</span>}
            <span className="orq-thread-order">{t.task}</span>
            {tools.length > 0 && <span className="orq-team-description">Herramientas · {tools.join(', ')}</span>}
            {activity && <span className="orq-team-description">Intento {activity.attempt || 1} · {activity.tokens.toLocaleString('es')} tokens{activity.recent.length > 0 && ' · ' + activity.recent.at(-1)}</span>}
            {result?.supervisor && <small className="orq-thread-step"><ShieldCheck size={14}/>{reviewState[result.supervisor.status]} · {result.supervisor.alerts.length} avisos</small>}
          </button>
          {t.temporary && <p className="orq-thread-details"><b>Instrucciones temporales</b><br/>{t.temporary.instructions}</p>}
          {result?.summary && <div className="orq-thread-outcome"><b>{result.kind === 'issue' ? 'Problema' : 'Resultado'}</b><Markdown text={result.summary}/></div>}
          <div className="tw-jump"><button className={compact} aria-label={'Ver ' + row.name + ' en el mapa · ' + t.id} onClick={()=>showMap(t.id)}>
            <Network size={13}/>Ver en el mapa
          </button></div>
          {open && <div className="orq-thread-details">
            {member.description && <p>{member.description}</p>}
            {member.skills?.length ? <p>Skills · {member.skills.join(', ')}</p> : null}
            {member.mcp?.length ? <p>MCP habilitados · {member.mcp.map(id => serverLabel(member, id)).join(', ')}</p> : null}
            {t.received !== undefined ? <Delivery json={t.received} names={names} sent={row.started}/> :
              <details><summary>Antecedentes estimados</summary><RecordList records={inheritedRecords(t, chat.rounds)}/></details>}
            {activity && activity.recent.length > 0 && <ol>{activity.recent.map((line,i) => <li key={i}>{line}</li>)}</ol>}
            {result?.supervisor && <ReviewPanel review={result.supervisor}/>}
            <p>{t.parent ? 'Delegada por ' + t.parent : 'Asignada por el orquestador'}</p>
            <RecordList records={records}/>
          </div>}
        </article>;
      })}
    </div>
    {verification && <div className="orq-team-review" data-state={verification.status}>
      <strong>{verification.by === 'planner' ? 'Coordinador · ' + (verification.status === 'met' ? 'Tanda aceptada' : 'Pendiente de decisión') :
        'Supervisor · ' + (verification.status === 'met' ? 'Tanda verificada' : verification.status === 'unmet' ? 'Requisitos pendientes' : 'Tanda sin verificar')}</strong>
      {verification.detail && <p>{verification.detail}</p>}
      {verification.forPerson && <p><b>Requiere tu intervención</b><br/>{verification.forPerson}</p>}
    </div>}
    {r.reason && r.reason !== verification?.detail && <p>{r.reason}</p>}
    {api && r.runId && r.media && galleryItems(r.media).length > 0 &&
      <Gallery api={api} runId={r.runId} events={r.media} labelOf={id => names.get(id) ?? id}/>}
  </section>;
}
