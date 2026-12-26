import { keepNodes } from './keepNodes';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Background,
  ReactFlow,
  applyNodeChanges,
  type Connection,
  type Edge as FlowEdge,
  useReactFlow,
  type NodeChange,
  type Viewport,
} from '@xyflow/react';
import { Braces, Copy, GitFork, LogIn, Pencil, Repeat2, Settings2, ShieldCheck, Trash2, Bot, Workflow } from 'lucide-react';
import { finalSteps, returnEdges, type Diagram, type ReviewPort, type RunEvent, isCoordinator, splitBranchIds } from '@orquestador/core';
import { deliverableLabel, edgeTraversals, isRequired, setRequired, t, type EditorSession, type LiveView, type SubdiagramProgress } from '@orquestador/editor';
import { EdgeInspector } from './EdgeInspector';
import { FIT_VIEW, offscreen, rowStretch, subtitle } from './canvasView';
import { activeRoute, CanvasControls } from './CanvasOrientation';
import { OrqNode, type NodeFile, type OrqFlowNode } from './OrqNode';
import { ResNode } from './ResNode';
import { BranchNode, branchFlowNodes, withoutBranchBoxes } from './BranchNode';
import { OrqEdge, OrqReturnEdge, type InsertHandler } from './OrqEdge';
import { ContextMenu, type MenuItem } from '../common';
import { useSession } from './useSession';
import type { AgentLook } from '../common';
import { insideView } from './NodeInside';
import { resourceEdges, resourceNodes, type CanvasNode, type PortHandlers } from './resourceNodes';

export { resourceEdges, resourceNodes, type CanvasNode };

export interface Selection {
  nodes: string[];
  edges: string[];
}

interface Props {
  session: EditorSession;
  onSelection: (s: Selection) => void;
  onReject: (message: string) => void;
  /** Estado de la ejecución para pintar en vivo (R15.1). */
  live?: LiveView;
  /** Lo que se pinta sobre el lienzo, según el nivel en pantalla [R60.32]. */
  overlay?: (path: readonly string[]) => ReactNode;
  /** Eventos de la ejecución en pantalla: con ellos, pulsar un hilo abre su inspector [R42.6]. */
  events?: readonly RunEvent[];
  /** Añade un nodo en una posición del lienzo (menú contextual); el agente abre la galería [R21.12]. */
  onAddAt?: (kind: 'agent' | 'router' | 'loop' | 'review' | 'transform' | 'coordinator', position: { x: number; y: number }, opts?: { human?: boolean }) => void;
  /** «Insertar transformación» en el menú de una conexión [R37.11]. */
  onInsertTransform?: (edgeId: string) => void;
  /** Doble clic en un nodo que no es un bucle: abre su ventana de ejecución [R15.12]. */
  onOpenNode?: (id: string) => void;
  /** Doble clic o «Configurar…» sobre un agente: abre la ventana «Configurar» [R64.1][R64.2]. */
  onConfigure?: (id: string) => void;
  /** Pide al inspector que enfoque el campo de nombre o de condición [R21.12]. */
  onEdit?: (what: 'label' | 'condition') => void;
  /** Selecciona un nodo desde fuera (p. ej. «En este diagrama») [R21.15]. */
  selectRequest?: { id: string; n: number; focus?: boolean; center?: boolean; restore?: { viewport: Viewport; ids: string[] } };
  /** Nombres de los agentes para el subtítulo de los nodos. */
  agentNames?: Readonly<Record<string, string>>;
  /** Botón «+» de una conexión: insertar un paso en medio [R32.8]. */
  onInsert?: InsertHandler;
  extras?: NodeExtras;
  /** Acciones del agente de un nodo para el menú del botón derecho [R32.34]. */
  agentMenu?: (agentId: string, nodeId: string) => AgentMenu;
  /** Ejecución en curso: no se mueve, conecta, inserta ni borra nada [R32.37]. */
  readOnly?: boolean;
  /** Soltar un diagrama del panel: lo añade como subdiagrama [R33.8]. */
  onAddSubdiagram?: (diagramId: string, position: { x: number; y: number }) => void;
  /** «Abrir el diagrama» desde el menú de un subdiagrama [R33.9]. */
  onOpenDiagram?: (diagramId: string) => void;
  /** «+» de un conector del agente: añadir skill/contexto o MCP solo a ese paso [R33.10]. */
  onAddKnowledge?: (nodeId: string, port: 'know' | 'mcp') => void;
  /** Soltar una skill, contexto o MCP de la paleta sobre un agente [R33.11]. */
  onDropKnowledge?: (nodeId: string, kind: 'skillIds' | 'contextIds' | 'mcpIds', id: string) => void;
}

/** Entradas del menú de un agente: arriba (Editar, Cambiar…) y su conocimiento agrupado [R32.34]. */
export interface AgentMenu {
  top: MenuItem[];
  knowledge: MenuItem[];
  /** Solo para el paso pulsado: conocimiento y MCP «solo aquí» y alta asistida [R30.10]. */
  here?: MenuItem[];
}

type MenuTarget = { x: number; y: number; kind: 'node' | 'edge' | 'pane'; id?: string; at?: { x: number; y: number } };

const nodeTypes = { orq: OrqNode, res: ResNode, branch: BranchNode };
const edgeTypes = { orq: OrqEdge, orqReturn: OrqReturnEdge };

/** Tipo de dato al arrastrar un nodo desde la paleta [R21.4]. */
export const DRAG_TYPE = 'application/x-orquestador-node';


/** Datos extra de las tarjetas (prototipo «Editor A»): conocimiento de cada agente y última entrada [R32.27]. */
export interface NodeExtras {
  agentChips?: Readonly<Record<string, string[]>>;
  entryText?: string | undefined;
  /** Nombres de skills, contextos y MCP para las fichas de lo añadido en un paso [R33.5]. */
  knowledgeNames?: Readonly<Record<string, string>>;
  /** Icono, tono y «pregunta antes de actuar» de cada agente [R39.5][R39.9]. */
  agentLooks?: Readonly<Record<string, AgentLook>>;
  /** Archivos que creó o cambió cada paso en la ejecución, por clave `ruta/id` [R54.1]. */
  stepFiles?: Readonly<Record<string, readonly NodeFile[]>>;
  /** «Ampliar» la vista previa de un archivo de un paso [R54.2]. */
  onOpenFile?: ((key: string, path: string) => void) | undefined;
  /** Vista previa pequeña de un archivo de un paso, para la tarjeta junto al nodo [R54.2]. */
  previewCard?: ((key: string, path: string) => ReactNode) | undefined;
  /** Cómo va cada subdiagrama por dentro, entrar en él y saltar a uno de sus pasos [R104.5–R104.7]. */
  progress?: Readonly<Record<string, SubdiagramProgress>> | undefined;
  onEnter?: ((nodeId: string) => void) | undefined;
  onGoTo?: ((key: string) => void) | undefined;
  /** Abre los avisos del Supervisor de un paso [R60.40]. */
  onAlerts?: ((key: string) => void) | undefined;
}

/** Fichas del agente y, marcadas con «+», lo añadido solo en este paso; como mucho tres [R32.27][R33.5]. */
function chipsOf(n: Diagram['nodes'][number], extra: NodeExtras): { chips?: string[] } {
  if (n.kind !== 'agent') return {};
  // Lo añadido al paso se dibuja enchufado a sus conectores; en la tarjeta queda lo que trae el agente [R33.10].
  const own = n.agentId ? (extra.agentChips?.[n.agentId] ?? []) : [];
  return own.length > 0 ? { chips: own.slice(0, 3) } : {};
}

/** Un paso con varias entradas espera a todas: «Espera a N» o, en vivo, «X de N listos» [R32.36]. */
function waitsOf(level: Diagram, path: readonly string[], id: string, live?: LiveView): { waits?: string } {
  // El retorno de una revisión no se espera, y sus salidas se excluyen entre sí: cuentan como una entrada [R34.21].
  const back = returnEdges(level);
  const incoming = level.edges.filter((e) => e.to === id && !back.has(e.id));
  const sources = [...new Set(incoming.map((e) => e.from))];
  if (sources.length < 2) return {};
  const running = live && live.status !== 'idle';
  if (!running) return { waits: t('node.waits', { n: sources.length }) };
  const done = sources.filter((src) => incoming.some((e) => e.from === src && live.edges.has([...path, e.id].join('/')))).length;
  return { waits: t('node.waits.live', { done, n: sources.length }) };
}

/** Nodos de React Flow para un nivel del diagrama, con su estado en vivo [R15.1][R15.5]. */
export function buildFlowNodes(
  level: Diagram,
  path: readonly string[],
  problems: Record<string, string[]>,
  live?: LiveView,
  agentNames: Readonly<Record<string, string>> = {},
  warningOnly: Readonly<Record<string, true>> = {},
  extra: NodeExtras = {},
  ports: PortHandlers = {},
): CanvasNode[] {
  // Pasos finales del entregable y subtítulo de la Salida [R46.13].
  const dlv = path.length === 0 ? level.deliverable : undefined;
  const finals = dlv && (dlv.notify ?? 'final') !== 'none' ? new Set(finalSteps(level)) : new Set<string>();
  const dlvLabel = deliverableLabel(dlv);
  const stretch = extra.progress ? rowStretch(level) : 1;
  // Solo para dibujar. La cuadrícula de pasos importados sin posición queda debajo de los ya colocados.
  const startY = level.nodes.reduce((y, n) => n.position ? Math.max(y, n.position.y + 170) : y, 40);
  let unplaced = 0;
  const main = level.nodes.map((n): OrqFlowNode => {
    const index = n.position ? -1 : unplaced++;
    const key = [...path, n.id].join('/');
    const runStatus = live?.nodeStatus[key];
    const loop = live?.loops[key];
    const review = live?.reviews[key];
    const gitActions = live?.gitActions[key];
    const prUrl = live?.gitLinks[key];
    const alerts = live?.alerts[key];
    const isolation = live?.isolation?.[key];
    const own = subtitle(n, agentNames, level);
    const sub = finals.has(n.id) ? (own !== undefined ? t('node.sub.final', { sub: own }) : t('node.sub.finalOnly')) : own;
    return {
      id: n.id,
      type: 'orq',
      position: n.position ? { x: n.position.x, y: n.position.y * stretch }
        : { x: 40 + (index % 4) * 295, y: (startY + Math.floor(index / 4) * 170) * stretch },
      data: {
        kind: n.kind,
        label: n.label ?? n.id,
        ...(sub ? { sub } : {}),
        problems: problems[n.id] ?? [],
        ...(warningOnly[n.id] ? { warnOnly: true } : {}),
        ...(n.kind === 'agent' ? { task: (n.task ?? '').trim().split('\n')[0]!.slice(0, 120) } : {}),
        ...chipsOf(n, extra),
        ...(n.kind === 'entry' && path.length === 0 ? { note: extra.entryText ? `«${extra.entryText.length > 60 ? `${extra.entryText.slice(0, 60)}…` : extra.entryText}»` : t('node.entry.note') } : {}),
        ...(n.kind === 'output' && path.length === 0 ? { note: dlvLabel ? t('node.output.deliverable', { what: dlvLabel }) : t('node.output.note') } : {}),
        ...waitsOf(level, path, n.id, live),
        ...(n.kind === 'loop' && n.loop ? { inner: n.loop.body.nodes.filter((b) => b.kind === 'agent' || b.kind === 'router' || b.kind === 'transform').map((b) => b.label ?? b.id).slice(0, 3), note: t('node.loop.max', { n: n.loop.maxIterations }) } : {}),
        ...(n.kind === 'review' && n.review ? { note: t('node.review.max', { n: n.review.maxRounds }), ...(n.review.mode === 'human' ? { human: true } : {}) } : {}),
        ...(runStatus ? { runStatus } : {}),
        ...(extra.progress?.[key]
          ? {
              inside: insideView(extra.progress[key]),
              ...(extra.onEnter ? { onEnter: () => extra.onEnter!(n.id) } : {}),
              ...(extra.onGoTo ? { onGoTo: extra.onGoTo } : {}),
            }
          : {}),
        ...(n.kind === 'agent' && n.agentId && extra.agentLooks?.[n.agentId] ? { look: extra.agentLooks[n.agentId] } : {}),
        // Mano levantada: este paso (o algo dentro de él) espera tu respuesta [R39.6].
        ...((live?.pending ?? []).some((q) => [...q.nodePath, q.nodeId].join('/') === key || `${q.nodePath.join('/')}/`.startsWith(`${key}/`)) ? { asking: true } : {}),
        ...(loop ? { loop } : {}),
        ...(review ? { review } : {}),
        ...(gitActions ? { gitActions } : {}),
        ...(prUrl ? { prUrl } : {}),
        ...(isolation ? { isolation } : {}),
        ...(alerts ? { alerts, ...(extra.onAlerts ? { onAlerts: () => extra.onAlerts!(key) } : {}) } : {}),
        // Fichas con lo que hizo el paso, colgadas debajo [R54.1].
        ...((extra.stepFiles?.[key]?.length ?? 0) > 0
          ? {
              files: extra.stepFiles![key]!,
              ...(extra.onOpenFile ? { onOpenFile: (path: string) => extra.onOpenFile!(key, path) } : {}),
              ...(extra.previewCard ? { renderPreview: (path: string) => extra.previewCard!(key, path) } : {}),
            }
          : {}),
        ...(n.kind === 'agent' && ports.onPort ? { onPort: (port: 'know' | 'mcp') => ports.onPort!(n.id, port) } : {}),
      },
    };
  });
  // Los hijos van detrás de sus padres, como pide React Flow.
  return [...main, ...level.nodes.flatMap((n) => resourceNodes(n, extra.knowledgeNames, ports.onRemove, { ports, ...(live ? { live } : {}), key: [...path, n.id].join('/') }))];
}

/** Aristas de React Flow; las recorridas en la ejecución se resaltan [R15.1] y solo la del paso en marcha se anima [R44.6]. Llevan el botón «+» [R32.8]. */
export function buildFlowEdges(level: Diagram, path: readonly string[], live?: LiveView, onInsert?: InsertHandler): FlowEdge[] {
  const name = (id: string) => level.nodes.find((n) => n.id === id)?.label ?? id;
  const back = returnEdges(level);
  const route = activeRoute(level, path, live);
  return level.edges.map((e) => {
    const traversed = live?.edges.has([...path, e.id].join('/')) ?? false;
    // Solo se anima la conexión hacia el paso que trabaja ahora; las recorridas quedan como hechas y, al terminar,
    // las que no se recorrieron se atenúan [R44.6].
    const target = live?.nodeStatus[[...path, e.to].join('/')];
    const active = live?.status === 'running' && traversed && (target === 'running' || target === 'queued' || target === 'waiting_input');
    const skipped = live !== undefined && live.status !== 'running' && live.status !== 'idle' && !traversed;
    // Salidas de una revisión: clase por puerto; el retorno va discontinuo, por debajo y sin «+» [R34.21].
    const classes = [e.port ? `orq-edge--${e.port}` : '', back.has(e.id) ? 'orq-edge--return' : '', isSplitEdge(level, e) ? 'orq-edge--split' : '', traversed ? 'is-traversed' : '', active ? 'is-active' : '', skipped ? 'is-skipped' : ''].filter(Boolean).join(' ');
    const max = level.nodes.find((n) => n.id === e.from)?.review?.maxRounds ?? 1;
    const base: FlowEdge = {
      id: e.id,
      source: e.from,
      target: e.to,
      ...(e.port ? { sourceHandle: e.port } : {}),
      ...(classes ? { className: classes } : {}),
      ...(route.has(e.id) ? { style: { stroke: 'var(--accent)', strokeWidth: 3 } } : {}),
      ...(active ? { animated: true } : {}),
    };
    if (back.has(e.id)) return { ...base, type: 'orqReturn', label: t('edge.return', { n: max }), data: { title: t('edge.return.title', { to: name(e.to), n: max }) } };
    return {
      ...base,
      // Con puerto, el nombre dice la salida: ✓ y ⏱ pueden ir al mismo nodo [R34.21].
      ...(onInsert ? { type: 'orq', data: { onInsert, fromName: e.port ? `${name(e.from)} · ${t(`review.port.${e.port}`)}` : name(e.from), toName: name(e.to) } } : {}),
      ...(e.condition ? { label: e.condition } : {}),
    };
  });
}


/** Conexión hacia una rama de un paso que reparte [R59.13]. */
const isSplitEdge = (level: Diagram, e: Diagram['edges'][number]) => isCoordinator(level.nodes.find((n) => n.id === e.from) ?? {}) && splitBranchIds(level, e.from).includes(e.to);

/** Lienzo de React Flow. La sesión es la fuente de verdad; el arrastre se confirma al soltar [R14.4]. */
export function Canvas({ session, onSelection, onReject, live, overlay, events, onAddAt, onOpenNode, onConfigure, onEdit, selectRequest, agentNames, onInsert, extras, agentMenu, readOnly = false, onAddSubdiagram, onOpenDiagram, onAddKnowledge, onDropKnowledge, onInsertTransform }: Props) {
  const flow = useReactFlow();
  const [menu, setMenu] = useState<MenuTarget>();
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const snap = useSession(session);
  // Al cargar otro diagrama o cambiar de nivel se encuadra todo el contenido.
  const levelKey = `${snap.diagram.id}|${snap.path.join('/')}`;
  const [inspect, setInspect] = useState<{ edgeId: string; x: number; y: number; level: string }>();
  const closeInspect = useCallback(() => setInspect(undefined), []);
  const hasRun = (events?.length ?? 0) > 0;
  const camera = useRef(0);
  const restored = useRef<string[] | undefined>(undefined);
  useEffect(() => {
    camera.current++;
    restored.current = undefined;
    const id = requestAnimationFrame(() => void flow.fitView({ duration: 0, ...FIT_VIEW }));
    return () => cancelAnimationFrame(id);
  }, [levelKey]);
  const ports = useMemo<PortHandlers>(
    () =>
      readOnly
        ? {}
        : {
            onPort: onAddKnowledge,
            diagramExtra: snap.diagram.extra,
            onToggleRequired: (stepId, kind, itemId) => {
              const node = session.getSnapshot().level.nodes.find((x) => x.id === stepId);
              if (!node) return;
              try {
                session.updateNode(stepId, { extra: setRequired(node.extra, kind, itemId, !isRequired(node.extra, kind, itemId)) });
              } catch (e) {
                onReject(e instanceof Error ? e.message : String(e));
              }
            },
            onRemove: (stepId, kind, itemId) => {
              const node = session.getSnapshot().level.nodes.find((x) => x.id === stepId);
              if (!node) return;
              try {
                session.updateNode(stepId, { extra: { ...node.extra, [kind]: (node.extra?.[kind] ?? []).filter((x) => x !== itemId) } });
              } catch (e) {
                onReject(e instanceof Error ? e.message : String(e));
              }
            },
          },
    [readOnly, onAddKnowledge, session, onReject, snap.diagram.extra],
  );
  const derived = useMemo<CanvasNode[]>(() => buildFlowNodes(snap.level, snap.path, snap.problems.byNode, live, agentNames, snap.problems.warningOnly, extras, ports), [snap.level, snap.problems, snap.path, live, agentNames, extras, ports]);
  const [nodes, setNodes] = useState<CanvasNode[]>(derived);
  // Al cambiar los datos (p. ej. el estado en vivo) se conserva la selección y la posición que se está arrastrando.
  const shownLevel = useRef(levelKey);
  useEffect(() => {
    // En otro nivel los ids se repiten (`agent-1`): nada de lo anterior vale, tampoco la selección.
    const moved = shownLevel.current !== levelKey;
    shownLevel.current = levelKey;
    setNodes((prev) => (moved ? derived : keepNodes(prev, derived, live !== undefined)));
  }, [derived]);

  // Los recuadros de las ramas van detrás de los pasos y los siguen al moverlos [R58.8].
  const shown = useMemo<CanvasNode[]>(() => {
    const boxes = live ? branchFlowNodes(snap.level, snap.path, nodes, live.branches) : [];
    return boxes.length > 0 ? ([...boxes, ...nodes] as unknown as CanvasNode[]) : nodes;
  }, [live, snap.level, snap.path, nodes]);

  useEffect(() => {
    if (!selectRequest) return;
    const id = selectRequest.id;
    const ids = selectRequest.restore?.ids ?? (id ? [id] : []);
    const token = ++camera.current;
    restored.current = selectRequest.restore?.ids;
    setNodes((cur) => cur.map((n) => ({ ...n, selected: ids.includes(n.id) })));
    // `''` quita la selección: cerrar el lateral de un paso no debe dejar una selección vacía que abra los ajustes del diagrama [R68.6].
    onSelection({ nodes: ids, edges: [] });
    if (selectRequest.restore) {
      const { viewport } = selectRequest.restore;
      // Después de cambiar de nivel, la restauración prevalece sobre el encuadre y el centrado de la selección.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (box.current && token === camera.current) void flow.setViewport(viewport);
      }));
      return;
    }
    if (id) reveal(id, selectRequest.center || selectRequest.focus);
    if (selectRequest.focus) {
      const handle = requestAnimationFrame(() => {
        const editor = document.querySelector<HTMLElement>('.orq-inspector [data-field="label"]');
        (id && editor ? editor : document.querySelector<HTMLElement>('.orq-launch-back'))?.focus();
      });
      return () => cancelAnimationFrame(handle);
    }
  }, [selectRequest]);

  const inspectedId = inspect && inspect.level === levelKey && hasRun ? inspect.edgeId : undefined;
  const edges = useMemo<FlowEdge[]>(
    () => [
      ...buildFlowEdges(snap.level, snap.path, live, readOnly ? undefined : onInsert).map((e) => (e.id === inspectedId ? { ...e, className: `${e.className ?? ''} is-inspected`.trim() } : e)),
      ...resourceEdges(derived),
    ],
    [snap.level, snap.path, live, onInsert, readOnly, derived, inspectedId],
  );
  const inspected = inspectedId ? snap.level.edges.find((e) => e.id === inspectedId) : undefined;
  const traversals = useMemo(() => (inspected && events ? edgeTraversals(events, inspected, snap.path) : []), [inspected, events, snap.path]);
  const stepName = (id: string): string => {
    const n = snap.level.nodes.find((x) => x.id === id);
    return n?.label ?? (n?.agentId ? agentNames?.[n.agentId] : undefined) ?? id;
  };

  const onNodesChange = useCallback((changes: NodeChange<CanvasNode>[]) => {
    const own = withoutBranchBoxes(changes);
    if (own.length > 0) setNodes((cur) => applyNodeChanges(own, cur));
  }, []);

  const box = useRef<HTMLDivElement>(null);
  /** Al elegir un paso que queda tapado o fuera, el lienzo se centra en él; tras abrirse el panel [R63.29]. */
  const reveal = useCallback(
    (id: string, center = false) => {
      const token = camera.current;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (token !== camera.current) return;
          const el = box.current;
          const node = flow.getInternalNode(id);
          if (!el || !node) return;
          const rect = { ...node.internals.positionAbsolute, width: node.measured.width ?? 0, height: node.measured.height ?? 0 };
          const vp = flow.getViewport();
          const size = { width: el.clientWidth, height: el.clientHeight };
          if (size.width === 0 || (!center && !offscreen(rect, vp, size))) return;
          if (center) {
            // El inspector acaba de abrirse. React Flow puede conservar aún el ancho anterior.
            void flow.setViewport({
              x: size.width / 2 - (rect.x + rect.width / 2) * vp.zoom,
              y: size.height / 2 - (rect.y + rect.height / 2) * vp.zoom,
              zoom: vp.zoom,
            }, { duration: 200 });
          } else {
            void flow.setCenter(rect.x + rect.width / 2, rect.y + rect.height / 2, { zoom: vp.zoom, duration: 200 });
          }
        }),
      );
    },
    [flow],
  );
  const onSelectionChange = useCallback(
    ({ nodes: ns, edges: es }: { nodes: { id: string }[]; edges: { id: string }[] }) => {
      onSelection({ nodes: ns.map((n) => n.id), edges: es.map((e) => e.id) });
      if (restored.current && ns.every(n => restored.current!.includes(n.id))) return;
      restored.current = undefined;
      if (ns.length === 1 && es.length === 0) reveal(ns[0]!.id);
    },
    [onSelection, reveal],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      const port = c.sourceHandle && ['approved', 'rejected', 'exhausted'].includes(c.sourceHandle) ? (c.sourceHandle as ReviewPort) : undefined;
      const res = session.tryConnect(c.source, c.target, port);
      if (!res.ok) onReject(res.message);
    },
    [session, onReject],
  );

  const guard = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      onReject(e instanceof Error ? e.message : String(e));
    }
  };
  const select = (nodeIds: string[], edgeIds: string[]) => {
    setNodes((cur) => cur.map((n) => ({ ...n, selected: nodeIds.includes(n.id) })));
    onSelection({ nodes: nodeIds, edges: edgeIds });
  };

  const items = (): MenuItem[] => {
    if (!menu) return [];
    if (menu.kind === 'node') {
      const node = snap.level.nodes.find((n) => n.id === menu.id);
      if (!node) return [];
      const fixed = node.kind === 'entry' || node.kind === 'output';
      const id = node.id;
      const am = node.kind === 'agent' && node.agentId && !isCoordinator(node) ? agentMenu?.(node.agentId, id) : undefined;
      const sub = node.kind === 'subdiagram' && node.subdiagram && onOpenDiagram ? [{ id: 'sub-open', label: t('sub.open'), icon: <Workflow size={16} />, onSelect: () => onOpenDiagram(node.subdiagram!.templateId) }] : [];
      const configure: MenuItem[] = node.kind === 'agent' && onConfigure ? [{ id: 'configure', label: t('menu.node.configure'), icon: <Settings2 size={16} />, onSelect: () => onConfigure(id) }] : [];
      // En una ejecución, también se entra en los subdiagramas [R104.7].
      const enter: MenuItem[] = session.canEnter(id) ? [{ id: 'enter', label: t(node.kind === 'loop' ? 'menu.node.enter' : 'inside.enter'), icon: <LogIn size={16} />, onSelect: () => session.enter(id) }] : [];
      if (readOnly && (sub.length > 0 || enter.length > 0)) return [...enter, ...sub];
      // En ejecución solo se puede consultar: abrir el agente y su conocimiento [R32.37][R64.2].
      if (readOnly) return [...configure, ...(am?.top.filter((x) => x.id === 'agent-edit') ?? []), ...(am?.knowledge.filter((x) => x.id !== 'skill-assign') ?? [])];
      return [
        ...sub,
        ...configure,
        ...(am?.top ?? []),
        { id: 'rename', label: t('menu.node.rename'), icon: <Pencil size={16} />, onSelect: () => { select([id], []); onEdit?.('label'); } },
        { id: 'duplicate', label: t('menu.node.duplicate'), icon: <Copy size={16} />, disabled: fixed, onSelect: () => guard(() => { const nid = session.duplicateNode(id); select([nid], []); }) },
        ...enter,
        ...(am?.knowledge ?? []),
        ...(am?.here ?? []),
        { id: 'delete', label: t('menu.node.delete'), icon: <Trash2 size={16} />, danger: true, disabled: fixed, group: am && (am.knowledge.length > 0 || (am.here?.length ?? 0) > 0) ? ' ' : undefined, onSelect: () => { guard(() => session.removeSelection({ nodes: [id] })); select([], []); } },
      ];
    }
    if (readOnly) return [];
    if (menu.kind === 'edge') {
      const edge = snap.level.edges.find((e) => e.id === menu.id);
      if (!edge) return [];
      const fromRouter = snap.level.nodes.find((n) => n.id === edge.from)?.kind === 'router';
      const id = edge.id;
      return [
        { id: 'condition', label: t('menu.edge.condition'), icon: <Pencil size={16} />, disabled: !fromRouter, onSelect: () => { select([], [id]); onEdit?.('condition'); } },
        ...(onInsertTransform ? [{ id: 'transform', label: t('menu.edge.transform'), icon: <Braces size={16} />, onSelect: () => onInsertTransform(id) }] : []),
        { id: 'delete', label: t('menu.edge.delete'), icon: <Trash2 size={16} />, danger: true, onSelect: () => { guard(() => session.removeSelection({ edges: [id] })); select([], []); } },
      ];
    }
    const at = menu.at ?? { x: 0, y: 0 };
    return [
      { id: 'agent', label: t('menu.pane.agent'), icon: <Bot size={16} />, onSelect: () => onAddAt?.('agent', at) },
      { id: 'router', label: t('menu.pane.router'), icon: <GitFork size={16} />, onSelect: () => onAddAt?.('router', at) },
      { id: 'loop', label: t('menu.pane.loop'), icon: <Repeat2 size={16} />, onSelect: () => onAddAt?.('loop', at) },
      { id: 'transform', label: t('menu.pane.transform'), icon: <Braces size={16} />, onSelect: () => onAddAt?.('transform', at) },
      { id: 'review', label: t('menu.pane.review'), icon: <ShieldCheck size={16} />, onSelect: () => onAddAt?.('review', at) },
    ];
  };

  return (
    <div
      ref={box}
      className="orq-canvas"
      data-testid="canvas"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault();
      }}
      onDrop={(e) => {
        const raw = e.dataTransfer.getData(DRAG_TYPE);
        if (!raw || readOnly) return;
        e.preventDefault();
        if (raw.startsWith('res:')) {
          // res:<tipo>:<id>: se suelta sobre un paso de agente [R33.11].
          const [, kind, ...rest] = raw.split(':');
          const el = (e.target as HTMLElement).closest('.react-flow__node');
          const nodeId = el?.getAttribute('data-id') ?? '';
          const node = session.getSnapshot().level.nodes.find((x) => x.id === nodeId);
          if (!node || node.kind !== 'agent') return onReject(t('res.drop.miss'));
          onDropKnowledge?.(nodeId, kind as 'skillIds' | 'contextIds' | 'mcpIds', rest.join(':'));
          return;
        }
        if (raw.startsWith('diagram:')) {
          onAddSubdiagram?.(raw.slice('diagram:'.length), flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
          return;
        }
        if (raw === 'coordinator') {
          onAddAt?.('coordinator', flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
          return;
        }
        if (raw === 'humanReview') {
          onAddAt?.('review', flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }), { human: true });
          return;
        }
        const kind = raw as 'agent' | 'router' | 'loop' | 'review' | 'transform';
        if (kind === 'agent' || kind === 'router' || kind === 'loop' || kind === 'review' || kind === 'transform') {
          onAddAt?.(kind, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
        }
      }}
    >
      <ReactFlow
        nodes={shown}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onConnect={onConnect}
        nodesDraggable={!readOnly}
        nodesConnectable={!readOnly}
        onNodeDragStop={(_e, _n, dragged) => {
          session.moveNodes(dragged.map((d) => ({ id: d.id, position: { x: d.position.x, y: d.position.y } })));
        }}
        // En solo lectura, el zoom se quedaría con el doble clic de los nodos y no se podría entrar en ellos.
        zoomOnDoubleClick={!readOnly}
        onNodeDoubleClick={(_e, n) => {
          if (session.canEnter(n.id)) session.enter(n.id);
          else if (n.data.kind === 'agent' && onConfigure) onConfigure(n.id);
          else onOpenNode?.(n.id);
        }}
        onSelectionChange={onSelectionChange}
        deleteKeyCode={null}
        elevateEdgesOnSelect
        onNodeContextMenu={(e, n) => {
          e.preventDefault();
          select([n.id], []);
          setMenu({ x: e.clientX, y: e.clientY, kind: 'node', id: n.id });
        }}
        onEdgeContextMenu={(e, ed) => {
          e.preventDefault();
          select([], [ed.id]);
          setMenu({ x: e.clientX, y: e.clientY, kind: 'edge', id: ed.id });
        }}
        onPaneContextMenu={(e) => {
          e.preventDefault();
          const ev = e as unknown as MouseEvent;
          setMenu({ x: ev.clientX, y: ev.clientY, kind: 'pane', at: flow.screenToFlowPosition({ x: ev.clientX, y: ev.clientY }) });
        }}
        onPaneClick={() => {
          closeMenu();
          closeInspect();
        }}
        onEdgeClick={(e, ed) => {
          // Con una ejecución en pantalla, el hilo muestra lo que viajó por él [R42.6].
          if (!hasRun || ed.id.startsWith('res-edge:')) return;
          closeMenu();
          setInspect({ edgeId: ed.id, x: e.clientX, y: e.clientY, level: levelKey });
        }}
        defaultEdgeOptions={{ interactionWidth: 28 }}
        fitView
        fitViewOptions={FIT_VIEW}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={24} size={1} color="var(--grid)" />
        <CanvasControls />
        {overlay?.(snap.path)}
      </ReactFlow>
      {snap.level.nodes.length <= 2 && <p className="orq-canvas__empty">{t('canvas.empty')}</p>}
      {menu && items().length > 0 && <ContextMenu x={menu.x} y={menu.y} items={items()} onClose={closeMenu} />}
      {inspected && inspect && (
        <EdgeInspector
          key={inspected.id}
          traversals={traversals}
          fromName={stepName(inspected.from)}
          toName={stepName(inspected.to)}
          toIsAgent={snap.level.nodes.find((x) => x.id === inspected.to)?.kind === 'agent'}
          at={{ x: inspect.x, y: inspect.y }}
          {...(extras?.knowledgeNames ? { names: extras.knowledgeNames } : {})}
          onClose={closeInspect}
          {...(onOpenNode ? { onOpenTarget: () => { onOpenNode(inspected.to); closeInspect(); } } : {})}
        />
      )}
    </div>
  );
}
