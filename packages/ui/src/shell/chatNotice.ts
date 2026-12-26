import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import type { ProjectApi, StudioView } from '@orquestador/editor';

type Summary = StudioView['chatStatus'];
export interface ChatNotice {
  state: 'working' | 'question' | 'approval' | 'paused' | 'blocked' | 'unknown' | 'idle';
  label: string;
  attention?: boolean;
  count?: number;
}

function describe(summary: Summary, read: boolean): ChatNotice {
  if (summary === undefined) return { state: 'unknown', label: 'Estado del chat desconocido' };
  if (summary?.pending || summary?.status === 'question') {
    const count = summary.pending || 1;
    return { state: 'question', count, attention: true, label: count === 1 ? '1 pregunta pendiente' : count + ' preguntas pendientes' };
  }
  switch (summary?.status) {
    case 'approval': return { state: 'approval', label: 'Pendiente de aprobación', attention: true };
    case 'paused': return { state: 'paused', label: 'En pausa' };
    case 'planning': case 'running': return { state: 'working', label: 'En curso' };
    case 'blocked': return { state: 'blocked', label: read ? 'Bloqueo consultado' : 'Bloqueo pendiente de consultar', attention: !read };
    case 'completed': return { state: 'idle', label: 'Completado' };
    case 'cancelled': return { state: 'idle', label: 'Cancelado' };
    default: return { state: 'idle', label: '' };
  }
}

/** Un canal por apertura de proyecto. El diálogo y la barra se relevan sin solapar las lecturas [R220.2]. */
export class ChatMonitor {
  private notice = describe(null, false);
  private readonly listeners = new Set<() => void>();
  private readonly readBlocks = new Map<string, number>();
  private inFlight?: Promise<void>;
  fromRail = false;
  snapshot = () => this.notice;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  report(summary: Summary, visible = false) {
    if (summary?.status === 'blocked' && visible) this.readBlocks.set(summary.id, summary.revision);
    const next = describe(summary, !!summary && this.readBlocks.get(summary.id) === summary.revision);
    if (next.label === this.notice.label) return;
    this.notice = next;
    this.listeners.forEach(fn => fn());
  }

  watch<T>(read: () => Promise<T>, accept: (result: T) => void) {
    let active = true;
    const tick = () => {
      if (!active || this.inFlight) return;
      this.inFlight = read().then(result => {
        if (active) accept(result);
      }, () => {
        if (active) this.report(undefined);
      }).finally(() => { this.inFlight = undefined; });
    };
    if (this.inFlight) void this.inFlight.then(tick);
    else tick();
    const timer = setInterval(tick, 1400);
    return () => { active = false; clearInterval(timer); };
  }
}

export const ChatMonitorContext = createContext<ChatMonitor | null>(null);

export function useChatMonitor() {
  const shared = useContext(ChatMonitorContext);
  return useMemo(() => shared ?? new ChatMonitor(), [shared]);
}

export function useChatNotice(api: ProjectApi, enabled: boolean) {
  const monitor = useChatMonitor();
  useEffect(() => {
    if (!enabled) return;
    monitor.fromRail = false;
    return monitor.watch(() => api.studio({ action: 'chatStatus' }), result => {
      monitor.report(result.ok ? result.value.chatStatus ?? null : undefined);
    });
  }, [monitor, api, enabled]);
  return useSyncExternalStore(monitor.subscribe, monitor.snapshot);
}
