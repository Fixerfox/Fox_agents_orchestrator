import type { CheckResult, Id, Payload } from '../../shared';
import type { PartialReason, VerifyFinding } from '../adapter';

/** Acciones que ve la revisión: las primeras y las últimas [R63.1]. */
const HEAD_ACTIONS = 10, TAIL_ACTIONS = 30;

/** Lo que el Supervisor sabe de un paso mientras trabaja. */
export interface StepTrail {
  nodeId: Id;
  path: readonly Id[];
  agentId?: Id;
  input: Payload;
  task?: string;
  /** Primeras acciones, últimas y cuántas se omitieron entre ambas [R63.1]. */
  head: string[];
  tail: string[];
  omitted: number;
  files: Set<string>;
  /** Archivos que pueden ser de otro paso: no cuentan a favor ni en contra [R107.6]. */
  uncertain: Set<string>;
  /** Cómo cambió cada archivo, para la evidencia [R75.7]. */
  changes: Map<string, { change?: 'created' | 'modified'; via?: string }>;
  /** Archivos que cambió un comando o un MCP: su diff no está entero [R110.1]. */
  partial: Map<string, PartialReason>;
  /** Trabajó en el espacio aislado de su rama [R110.10]. */
  isolated?: boolean;
  /** Herramientas que fallaron y sus últimos mensajes [R75.7]. */
  toolErrors: { count: number; last: string[] };
  checks: CheckResult[];
  verification?: { met: boolean; findings: VerifyFinding[] };
  /** Ya se revisó antes de cerrarse [R62.1]. */
  checked?: boolean;
}

export function pushAction(trail: StepTrail, text: string): void {
  if (trail.head.length < HEAD_ACTIONS) return void trail.head.push(text);
  trail.tail.push(text);
  if (trail.tail.length > TAIL_ACTIONS) {
    trail.tail.shift();
    trail.omitted++;
  }
}

export const actionsOf = (t: StepTrail): string[] => [...t.head, ...(t.omitted > 0 ? [`… (${t.omitted} acciones omitidas) …`] : []), ...t.tail];
