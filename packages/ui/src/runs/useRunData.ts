import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { innerFrom, type Diagram, type InnerDiagram, type RunEvent } from '@orquestador/core';
import { newTokens, tokensText, type ProjectApi, type RunSnapshot, type HistoryRow, RunClient, settleLive, runInner, runProgress, runTimeline, t } from '@orquestador/editor';
import { nodeLabel, money, diagramLabel } from './runFormat';

/** Reloj que avanza cada segundo mientras algo sigue en marcha (barras abiertas del cronograma). */
export function useNow(active: boolean, now: () => number): number {
  const [value, setValue] = useState(now);
  useEffect(() => {
    setValue(now());
    if (!active) return;
    const id = setInterval(() => setValue(now()), 1000);
    return () => clearInterval(id);
  }, [active, now]);
  return value;
}

/** Nombre de un paso de una ejecución. */
export type RunLabeler = (runId: string, nodeId: string, nodePath?: readonly string[]) => string;

/** Nombres de los pasos de varias ejecuciones, con el diagrama y los subdiagramas que usó cada una [R104.3]. */
export function useRunLabels(api: ProjectApi, runs: readonly { runId: string; diagramId: string }[]): RunLabeler {
  const [cache, setCache] = useState<Record<string, { diagram: Diagram | undefined; copies: Diagram[] }>>({});
  const key = runs.map((r) => `${r.runId} ${r.diagramId}`).sort().join('|');
  useEffect(() => {
    let alive = true;
    for (const pair of key ? key.split('|') : []) {
      const [runId, diagramId] = pair.split(' ') as [string, string];
      if (runId in cache) continue;
      void (async () => {
        const [own, copies] = await Promise.all([api.runDiagram(runId), api.runDiagrams(runId)]);
        let diagram = own.ok && own.value ? own.value : undefined;
        if (!diagram) {
          const now = await api.loadDiagram(diagramId);
          if (now.ok) diagram = now.value;
        }
        if (alive) setCache((c) => ({ ...c, [runId]: { diagram, copies: copies.ok ? copies.value : [] } }));
      })();
    }
    return () => {
      alive = false;
    };
  }, [api, key]);
  return useCallback((runId, nodeId, nodePath) => nodeLabel(cache[runId]?.diagram, nodeId, nodePath, innerFrom(cache[runId]?.copies ?? [])), [cache]);
}

/**
 * Todo lo que se ve de una ejecución, a partir de sus eventos: lo comparten la vista de la ejecución y su modal
 * [R35.8][R44.1]. `ready` es falso mientras se carga.
 */
export function useRunData(api: ProjectApi, runId: string, main: RunSnapshot, row: HistoryRow | undefined, listLoaded: boolean, now: () => number, version = 0, agentNames: Readonly<Record<string, string>> = {}) {
  // Tras «Dar por bueno» se vuelve a leer del disco: el evento nuevo no llega por el bus de una ejecución cerrada [R65.8].
  const isMain = runId === main.runId && version === 0;
  // Un cliente propio para ejecuciones que no son la que se sigue en vivo: así no se deja de seguir aquella [R35.12].
  const [viewSnap, setViewSnap] = useState<RunSnapshot | undefined>(undefined);
  useEffect(() => {
    if (isMain) return;
    const viewer = new RunClient(api);
    const off = viewer.subscribe(() => setViewSnap(viewer.getSnapshot()));
    void viewer.attach(runId);
    return () => {
      off();
      void viewer.detach();
      viewer.dispose();
    };
  }, [api, runId, isMain, version]);
  const snap = isMain ? main : viewSnap;
  const events = snap?.events ?? [];
  const rawLive = snap?.live;
  // Si sigue en marcha lo decide quien la ejecuta (la que se sigue en vivo o la lista), nunca solo sus eventos [R35.13].
  const running = isMain ? rawLive?.status === 'running' : row?.status === 'running';
  const finishedEv = events.find((e): e is Extract<RunEvent, { type: 'run.finished' }> => e.type === 'run.finished');
  const acceptedEv = events.find((e): e is Extract<RunEvent, { type: 'run.accepted' }> => e.type === 'run.accepted');
  // Con eventos pero sin `run.finished` y sin nadie que la ejecute: se interrumpió [R35.13].
  const interrupted = !running && events.length > 0 && !finishedEv;
  const live = useMemo(() => (rawLive && !running ? settleLive(rawLive) : rawLive), [rawLive, running]);
  const nowValue = useNow(running, now);
  const started = events.find((e): e is Extract<RunEvent, { type: 'run.started' }> => e.type === 'run.started');
  const diagramId = row?.diagramId ?? started?.diagramId;
  const { diagram, old } = useRunDiagram(api, runId, diagramId);
  const copies = useRunCopies(api, runId);
  // Los niveles no cambian con cada evento: si lo hicieran, el lienzo volvería siempre al principal [R104.9].
  const latest = useRef({ events, agentNames });
  latest.current = { events, agentNames };
  const inner = useMemo<InnerDiagram>(() => (copies ? runInner(copies, () => latest.current.events, (id) => latest.current.agentNames[id]) : (n) => n.loop?.body), [copies]);
  // Las marcas de retorno nombran la revisión como se ve en el diagrama [R35.17].
  const timeline = useMemo(
    () => runTimeline(events, nowValue, { settled: !running, label: (id, path) => nodeLabel(diagram ?? undefined, id, path, inner) }),
    [events, nowValue, running, diagram, inner],
  );
  const label = useCallback((nodeId: string, nodePath: readonly string[] = []) => nodeLabel(diagram ?? undefined, nodeId, nodePath, inner), [diagram, inner]);
  const progress = useMemo(() => (diagram && live ? runProgress(diagram, live, inner) : {}), [diagram, live, inner]);
  // Sin la lista no se sabe si una ejecución ajena sigue en marcha: se espera antes de afirmar nada [R35.13].
  const ready = !!snap && !!live && events.length > 0 && (isMain || listLoaded);
  const measured = events.some((e) => e.type === 'agent.usage');
  const tokens = live ? newTokens(live.usage) : 0;
  const cachedTokens = live?.usage.cachedTokens ?? 0;
  const usageText = !measured && !running ? t('runs.noUsage') : `${cachedTokens > 0 ? tokensText(tokens, cachedTokens) : `${tokens.toLocaleString('es-ES')} tokens`} · ${money(live?.usage.costUsd ?? 0)}`;
  const input = row?.input || (events.find((e) => e.type === 'node.started' && e.nodeId === 'entry' && !e.nodePath) as { input?: { text?: string } } | undefined)?.input?.text || '';
  const startTs = events[0]?.ts;
  const endTs = finishedEv?.ts ?? (running ? undefined : events[events.length - 1]?.ts);
  const duration = startTs ? Math.max(0, ((endTs ? Date.parse(endTs) : nowValue) - Date.parse(startTs)) / 1000) : 0;
  const status = interrupted ? 'interrupted' : running ? 'running' : acceptedEv ? 'succeeded' : (finishedEv?.status ?? live?.status ?? 'running');
  const reason = acceptedEv?.reason ?? finishedEv?.reason ?? row?.reason;
  const accepted = acceptedEv ? { by: acceptedEv.by, reason: acceptedEv.reason, ...(acceptedEv.previousReason !== undefined ? { previousReason: acceptedEv.previousReason } : {}) } : undefined;
  const title = diagram?.name ?? diagramLabel(row);
  return { snap, events, live, running, diagram, old, inner, progress, timeline, label, nowValue, ready, measured, tokens, cachedTokens, usageText, input, duration, status, reason, title, accepted };
}

export type RunData = ReturnType<typeof useRunData>;

/** Copias de los subdiagramas que usó la ejecución; nada mientras se piden [R104.2]. */
function useRunCopies(api: ProjectApi, runId: string): Diagram[] | undefined {
  const [state, setState] = useState<{ runId: string; copies: Diagram[] }>();
  useEffect(() => {
    let alive = true;
    void api.runDiagrams(runId).then((r) => alive && setState({ runId, copies: r.ok ? r.value : [] }));
    return () => {
      alive = false;
    };
  }, [api, runId]);
  return state?.runId === runId ? state.copies : undefined;
}

/**
 * Diagrama de una ejecución tal como estaba al arrancar (R35.16). Si no se guardó (ejecuciones
 * anteriores) se usa el actual y `old` lo indica; `null` si tampoco existe ya.
 */
function useRunDiagram(api: ProjectApi, runId: string, diagramId: string | undefined): { diagram: Diagram | null | undefined; old: boolean } {
  const [state, setState] = useState<{ runId?: string; diagram: Diagram | null | undefined; old: boolean }>({ diagram: undefined, old: false });
  useEffect(() => {
    let alive = true;
    // Lo que ya se ve sigue ahí hasta que llegue lo nuevo: vaciarlo desmontaría el lienzo [R15.16].
    void (async () => {
      const own = await api.runDiagram(runId);
      if (!alive) return;
      if (own.ok && own.value) return setState((s) => (s.runId === runId && s.diagram === own.value ? s : { runId, diagram: own.value, old: false }));
      if (!diagramId) return;
      const now = await api.loadDiagram(diagramId);
      if (alive) setState({ runId, diagram: now.ok ? now.value : null, old: now.ok });
    })();
    return () => {
      alive = false;
    };
  }, [api, runId, diagramId]);
  return state.runId === runId ? state : { diagram: undefined, old: false };
}
