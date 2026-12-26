import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { TeamChat } from '@orquestador/core';

type Selection = { start: number; end: number; direction: HTMLTextAreaElement['selectionDirection'] };
type Draft = { thread: string; text: string; selection: Selection };

// El puente del renderer identifica la ventana. Nunca se envían los borradores por el puente.
const windows = new WeakMap<object, Drafts>();
class Drafts {
  readonly entries = new Map<string, Draft>();
  readonly newChats = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private version = 0;
  snapshot = () => this.version;
  // El historial solo necesita existencia por hilo, incluido el mensaje inicial aún sin id.
  threadLookup(projectId: string) {
    const threads = new Set([...this.entries.values()].map(d => d.thread));
    return (chatId?: string) => threads.has(threadKey(projectId, chatId));
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  change(key: string, value?: Draft) {
    if (value) this.entries.set(key, value);
    else this.entries.delete(key);
    this.version++;
    this.listeners.forEach(listener => listener());
  }
}

export function chatDrafts(bridge: object) {
  let drafts = windows.get(bridge);
  if (!drafts) {
    drafts = new Drafts();
    windows.set(bridge, drafts);
  }
  return drafts;
}

function purpose(chat?: TeamChat | null) {
  if (chat?.status === 'approval' || chat?.status === 'question') {
    return [chat.status, chat.rounds.length, chat.messages.length];
  }
  if (chat && ['planning', 'running', 'paused'].includes(chat.status)) return ['guide', chat.turnStart];
  return ['message'];
}

function selection(field: HTMLTextAreaElement): Selection {
  return { start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection };
}

function threadKey(projectId: string, chatId?: string) {
  return JSON.stringify([projectId, chatId ?? null]);
}

export function useChatDraft(bridge: object, projectId: string, chat: TeamChat | null | undefined, visible: boolean) {
  const drafts = chatDrafts(bridge);
  useSyncExternalStore(drafts.subscribe, drafts.snapshot);
  const thread = threadKey(projectId, chat?.id);
  const key = JSON.stringify([thread, ...purpose(chat)]);
  const entry = drafts.entries.get(key);
  const previous = !entry && [...drafts.entries].find(([, draft]) => draft.thread === thread);
  const hasNewDraft = !!chat && drafts.entries.has(JSON.stringify([threadKey(projectId), ...purpose()]));
  const field = useRef<HTMLTextAreaElement>(null);
  const editing = useRef<string | undefined>(undefined);
  const recovering = useRef(false);
  const lastThread = useRef<string | undefined>(undefined);

  const saveSelection = () => {
    const node = field.current;
    const draft = drafts.entries.get(key);
    if (node && draft && node.value === draft.text) draft.selection = selection(node);
  };
  const focus = () => {
    const node = field.current;
    if (!node) return;
    const saved = drafts.entries.get(key)?.selection;
    node.focus();
    if (saved) node.setSelectionRange(saved.start, saved.end, saved.direction);
  };
  useLayoutEffect(() => {
    if (!visible) {
      lastThread.current = undefined;
      return;
    }
    // Un cambio de fase en segundo plano no debe robar el foco a otra respuesta [R220.4].
    if (thread !== lastThread.current || document.activeElement === field.current) focus();
    lastThread.current = thread;
    return () => {
      saveSelection();
      editing.current = undefined;
    };
  }, [key, visible]);
  useLayoutEffect(() => {
    if (recovering.current && visible) focus();
    recovering.current = false;
  }, [entry]);

  const write = (text: string) => {
    editing.current = key;
    const range = field.current?.value === text ? selection(field.current) : { start: text.length, end: text.length, direction: 'none' as const };
    drafts.change(key, text ? { text, selection: range, thread } : undefined);
  };
  // El cierre captura la versión enviada. Volver a escribir el mismo texto crea una versión nueva.
  const clear = () => {
    if (entry && drafts.entries.get(key) === entry) drafts.change(key);
  };
  const recover = () => {
    if (!previous || drafts.entries.has(key)) return;
    const [oldKey, draft] = previous;
    if (drafts.entries.get(oldKey) !== draft) return;
    editing.current = undefined;
    recovering.current = true;
    drafts.entries.delete(oldKey);
    drafts.change(key, draft);
  };
  return { text: entry?.text ?? '', write, clear, field, saveSelection, hasNewDraft,
    recovered: !!entry && editing.current !== key, recover: previous ? recover : undefined };
}
