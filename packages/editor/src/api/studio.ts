import type { Engine, PendingQuestion, TeamAgent, TeamChat, TeamLimits, WorkRecord } from '@orquestador/core';
import { isObject, safeId, UNHANDLED, type RequestCheck } from './check';
import { CHANNELS } from './contract';

type Resource = 'agents' | 'diagrams' | 'skills' | 'contexts' | 'templates';
export interface StudioConfig { context: string; version: number; roles: [string, string][] }
/** Proyección para la navegación, sin textos, rutas ni transcripción [R220.4]. */
export function chatStatusOf(chat: TeamChat | null | undefined, pending = 0) {
  return chat ? { id: chat.id, status: chat.status, revision: chat.messages.length, pending } : null;
}
export interface StudioView {
  engine?: Engine;
  global: boolean;
  projects: { id: string; name: string; running: number; current: boolean; global?: boolean; recentId?: string; folder?: string }[];
  chats?: { id: string; title: string; updatedAt: string; status: TeamChat['status'] }[];
  config?: StudioConfig;
  versions?: number[];
  resources?: { kind: Resource; id: string; name: string; local: boolean }[];
  chat?: TeamChat | null;
  chatStatus?: ReturnType<typeof chatStatusOf>;
  pending?: PendingQuestion[];
  records?: WorkRecord[];
  contextText?: string;
  profiles?: TeamAgent[];
  recall?: import('@orquestador/core').RecallIndex;
}
export type StudioRequest =
  | { action: 'guide'; chatId: string; runId: string; taskId: string; text: string }
  | { action: 'recall'; enabled?: boolean; forget?: string; clear?: true }
  | { action: 'overview' | 'global' | 'publish' | 'team' | 'chatStatus' | 'approve' | 'pause' | 'resume' | 'cancel' | 'history' }
  | { action: 'switch' | 'records'; id: string }
  | { action: 'selectChat'; id: string }
  | { action: 'configure'; config: StudioConfig }
  | { action: 'copy'; id: string; kind: Resource; global: boolean }
  | { action: 'context'; scope: 'project' | 'run'; agentId?: string; chatId?: string; text?: string; replace?: boolean }
  | { action: 'start'; goal: string; chatId?: string; limits?: Omit<TeamLimits, 'allowed'> & { allowed?: string[] } }
  | { action: 'save'; name: string; global: boolean }
  | { action: 'reply'; text: string; questionId?: string; chatId?: string };

export function parseStudioRequest(channel: string, value: unknown, { bad, exact, str }: RequestCheck) {
  if (channel !== CHANNELS.studio) return UNHANDLED;
  if (!isObject(value)) throw bad('Operación no válida');
  const op = value.action;
  const keys = (...fields: string[]) => exact(value, ['action', ...fields]);
  const checkId = (id: unknown) => { if (!safeId(id)) throw bad('Identificador no válido'); };
  const integer = (v: unknown, min: number, max: number) => {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw bad('Límite no válido');
  };
  switch (op) {
    case 'overview': case 'global': case 'publish': case 'team': case 'chatStatus': case 'approve': case 'pause': case 'resume': case 'cancel': case 'history': keys(); break;
    case 'switch': case 'records': case 'selectChat': keys('id'); checkId(value.id); break;
    case 'guide':
      keys('chatId','runId','taskId','text');
      checkId(value.chatId);
      checkId(value.runId);
      checkId(value.taskId);
      if (!str(value.text, 'indicación', 1500, 1).trim()) throw bad('Falta la indicación');
      break;
    case 'recall':
      keys('enabled','forget','clear');
      if (Object.keys(value).length > 2 || (value.enabled !== undefined && typeof value.enabled !== 'boolean') ||
          (value.clear !== undefined && value.clear !== true)) throw bad('Cambio de memoria no válido');
      if (value.forget !== undefined) checkId(value.forget);
      break;
    case 'context':
      keys('scope','agentId','chatId','text','replace');
      if (value.scope !== 'project' && value.scope !== 'run') throw bad('Ámbito de contexto desconocido');
      if (value.agentId !== undefined) checkId(value.agentId);
      if (value.chatId !== undefined) checkId(value.chatId);
      if (value.text !== undefined) str(value.text, 'contexto', 12000);
      if (value.replace !== undefined && typeof value.replace !== 'boolean') throw bad('Sustitución no válida');
      break;
    case 'configure': {
      keys('config');
      const c = value.config;
      if (!isObject(c)) throw bad('Configuración no válida');
      exact(c, ['context','roles','version']);
      str(c.context, 'contexto', 12000);
      integer(c.version, 0, 100000);
      if (!Array.isArray(c.roles) || c.roles.length > 200) throw bad('Roles no válidos');
      for (const pair of c.roles) {
        if (!Array.isArray(pair) || pair.length !== 2) throw bad('Asignación no válida');
        pair.forEach(checkId);
      }
      break;
    }
    case 'copy':
      keys('kind','id','global');
      checkId(value.id);
      if (!['agents','diagrams','skills','contexts','templates'].includes(str(value.kind, 'tipo', 12)) || typeof value.global !== 'boolean') throw bad('Destino no válido');
      break;
    case 'save':
      keys('name','global');
      if (!str(value.name, 'nombre', 60, 1).trim() || typeof value.global !== 'boolean') throw bad('Destino no válido');
      break;
    case 'start': {
      keys('limits','goal','chatId');
      if (value.chatId !== undefined) checkId(value.chatId);
      if (!str(value.goal, 'objetivo', 10000, 1).trim()) throw bad('Falta el objetivo');
      const l = value.limits;
      if (l === undefined) break;
      if (!isObject(l)) throw bad('Faltan límites');
      exact(l, ['mode','parallel','rounds','tokens','depth','allowed','simpleModel','complexModel','profile']);
      if (l.profile !== undefined && !['economy','balanced','quality','exhaustive','custom'].includes(str(l.profile,'perfil',16))) throw bad('Perfil no válido');
      for (const model of [l.simpleModel, l.complexModel]) if (model !== undefined) checkId(model);
      if (!['assisted','guided','auto'].includes(str(l.mode, 'modo', 10))) throw bad('Modo no válido');
      integer(l.parallel, 1, 8);
      integer(l.depth, 0, 5);
      integer(l.rounds, 1, 8);
      if (l.tokens !== undefined) integer(l.tokens, 100, 5000000);
      if (l.allowed === undefined) break;
      if (!Array.isArray(l.allowed) || l.allowed.length > 100) throw bad('Equipo no válido');
      l.allowed.forEach(checkId);
      break;
    }
    case 'reply':
      keys('text','questionId','chatId');
      if (value.chatId !== undefined) checkId(value.chatId);
      if (!str(value.text, 'respuesta', 5000, 1).trim()) throw bad('Falta el mensaje');
      if (value.questionId !== undefined) checkId(value.questionId);
      break;
    default: throw bad('Operación de espacio desconocida');
  }
  return value;
}
