import type { Recollection } from '../execution';
import type { Diagram } from '../diagrams';
import type { AgentDefinition, ContextDefinition, McpServerDefinition, MemoryEntry, SkillDefinition } from '../knowledge';
import type { Id } from '../shared';

/**
 * Lectura de la biblioteca del proyecto [R56.3]. Con `runId` se lee la copia de esa ejecución si la hay [R52.1];
 * una lectura sin copias ignora el `runId`.
 */
export interface LibraryReader {
  /** Solo contexto estructurado del titular presente en las instrucciones de la instantánea. */
  privateSource?(agentId: Id, instructions: string): string | undefined;
  recollections?(runId?: Id): Promise<Recollection[]>;
  agents(runId?: Id): Promise<AgentDefinition[]>;
  contexts(runId?: Id): Promise<ContextDefinition[]>;
  skills(runId?: Id): Promise<SkillDefinition[]>;
  mcp(runId?: Id): Promise<McpServerDefinition[]>;
  /** Rechaza si el diagrama no existe. */
  diagram(id: Id, runId?: Id): Promise<Diagram>;
  diagramIds(): Promise<Id[]>;
  /** Memoria del proyecto; con `runId`, la de la copia de la ejecución [R76.13]. */
  projectMemory?(runId?: Id): Promise<MemoryEntry[]>;
}
