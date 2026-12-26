import { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { pathKey, type Diagram, type InnerDiagram, type RunEvent } from '@orquestador/core';
import { attentionOutside, EditorSession, filesByStep, isFromEvents, supervisorView, t, type LiveView, type MessageKey, type SubdiagramProgress } from '@orquestador/editor';
import { Breadcrumbs, Canvas, useSession } from '../diagrams';
import { statusLabel } from './runFormat';
import { SupervisorOverlay } from './SupervisorOverlay';
import { RunNavigator } from './RunNavigator';

/** Paso al que ir: entra en su nivel y lo selecciona. `n` cambia en cada petición. */
export interface StepFocus {
  key: string;
  n: number;
}

interface Props {
  diagram: Diagram;
  live: LiveView;
  events: readonly RunEvent[];
  agentNames: Readonly<Record<string, string>>;
  onSelect: (key: string) => void;
  picked?: string | undefined;
  onRestorePick?: (key: string | undefined) => void;
  onOpenFile?: (key: string, path: string) => void;
  previewCard?: (key: string, path: string) => ReactNode;
  label?: (id: string, path: readonly string[]) => string;
  onSupervisor?: (key?: string) => void;
  /** «Ver las N entradas» de la memoria [R69.4]. */
  onMemory?: () => void;
  /** Qué hay dentro de cada subdiagrama y cómo va [R104.5][R104.7]. */
  inner?: InnerDiagram;
  progress?: Readonly<Record<string, SubdiagramProgress>>;
  focus?: StepFocus | undefined;
  onGoTo?: (key: string) => void;
}

/** Lienzo de solo lectura con el diagrama de la ejecución y el estado de cada paso [R35.9], también por dentro [R104.7]. */
export function RunCanvas({ diagram, live, events, agentNames, onSelect, picked, onRestorePick, onOpenFile, previewCard, label, onSupervisor, onMemory, inner, progress, focus, onGoTo }: Props) {
  const session = useMemo(() => {
    const s = new EditorSession(diagram, inner ?? ((n) => n.loop?.body));
    s.setReadOnly(true);
    return s;
  }, [diagram, inner]);
  const snap = useSession(session);
  const here = snap.path.join('/');
  const box = useRef<HTMLDivElement>(null);
  const [request, setRequest] = useState<ComponentProps<typeof Canvas>['selectRequest']>();

  // Solo se cambia de nivel cuando alguien lo pide [R104.9].
  useEffect(() => {
    if (!focus) return;
    const parts = focus.key.split('/');
    const id = parts.pop()!;
    session.goTo(parts);
    if (session.getSnapshot().path.length === parts.length) setRequest({ id, n: focus.n });
  }, [session, focus]);

  // Al cambiar de nivel, el nodo pulsado desaparece: el foco pasa a la miga de donde se está [R104.14].
  const last = useRef(here);
  useEffect(() => {
    if (last.current === here) return;
    last.current = here;
    if (here !== '') box.current?.querySelector<HTMLElement>('.orq-crumbs [aria-current="page"]')?.focus();
  }, [here]);

  // Escape sube un nivel, salvo si hay un campo, un menú o una ventana que lo necesitan [R104.8].
  useEffect(() => {
    if (here === '') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      session.up();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [here, session]);

  // Fichas con los archivos de cada paso, debajo de su nodo [R54.1], y lo de dentro de los subdiagramas [R104.5].
  const files = useMemo(() => filesByStep(events), [events]);
  const extras = useMemo(
    () => ({
      stepFiles: files,
      onEnter: (id: string) => session.enter(id),
      ...(progress ? { progress } : {}),
      ...(onGoTo ? { onGoTo } : {}),
      ...(onOpenFile ? { onOpenFile } : {}),
      ...(previewCard ? { previewCard } : {}),
      ...(onSupervisor ? { onAlerts: onSupervisor } : {}),
    }),
    [files, session, progress, onGoTo, onOpenFile, previewCard, onSupervisor],
  );
  const pick = (id: string) => onSelect(pathKey(session.getSnapshot().path, id));
  // La tarjeta y la memoria salen de los eventos: sin Supervisor, no hay nada que pintar [R60.32].
  const watch = useMemo(() => supervisorView(events, live.status === 'running', label ?? ((id) => id)), [events, live.status, label]);
  const outside = here === '' || !onGoTo ? undefined : attentionOutside(live, snap.path);
  const crumbState = (path: readonly string[]) => {
    const status = path.length === 0 ? live.status : live.nodeStatus[path.join('/')];
    return status && status !== 'idle' ? <span className={`orq-pill is-${status}`}>{path.length === 0 ? statusLabel(status, live.paused) : t(`node.status.${status}` as MessageKey)}</span> : null;
  };
  const split = (key: string) => {
    const parts = key.split('/');
    const id = parts.pop()!;
    return label?.(id, parts) ?? id;
  };
  return (
    <div ref={box} className="orq-runcanvas">
      {here !== '' && <Breadcrumbs crumbs={snap.crumbs} onGo={(path) => session.goTo(path)} onUp={() => session.up()} mark={(c) => crumbState(c.path)} />}
      <p className="orq-sr" role="status">
        {here === '' ? '' : t('inside.here', { name: snap.crumbs[snap.crumbs.length - 1]!.label })}
      </p>
      {isFromEvents(snap.level) && (
        <p className="orq-run__note" role="note">
          {t('inside.noCopy')}
        </p>
      )}
      {outside && (
        <p className="orq-run__note orq-run__link" role="note">
          {t(outside.kind === 'waiting' ? 'inside.elsewhere.waiting' : 'inside.elsewhere.failed', { name: split(outside.key) })}
          <button type="button" className="orq-btn orq-btn--small" onClick={() => onGoTo!(outside.key)}>
            {t('inside.go')}
          </button>
        </p>
      )}
      <ReactFlowProvider>
        <RunNavigator live={live} diagram={diagram} inner={inner} path={snap.path} picked={picked} label={split}
          onJump={({ path, id }) => {
            session.goTo(path);
            setRequest(prev => ({ id, n: (prev?.n ?? 0) + 1, center: true }));
          }}
          onRestore={saved => {
            session.goTo(saved.path);
            setRequest(prev => ({ id: '', n: (prev?.n ?? 0) + 1, restore: saved }));
            onRestorePick?.(saved.picked);
          }}
        />
        <Canvas
          session={session}
          live={live}
          events={events}
          readOnly
          {...(watch ? { overlay: (path: readonly string[]) => <SupervisorOverlay view={watch} path={path} onOpen={onSupervisor} onMemory={onMemory} /> } : {})}
          agentNames={agentNames}
          extras={extras}
          {...(request ? { selectRequest: request } : {})}
          onReject={() => {}}
          onSelection={(sel) => sel.nodes.length === 1 && pick(sel.nodes[0]!)}
          onOpenNode={pick}
        />
      </ReactFlowProvider>
    </div>
  );
}
