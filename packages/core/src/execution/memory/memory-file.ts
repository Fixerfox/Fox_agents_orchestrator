import { innerFrom, levelAt, type Diagram } from '../../diagrams';
import type { Id } from '../../shared';
import type { RunEvent } from '../events';
import { renderMemory } from './memory-render';
import { memoryFromEvents, type RunMemory } from './run-memory';

/** Versión del formato de `memory.json` [R72.20]. */
export const MEMORY_FILE_VERSION = 1;

/** Etiqueta de un paso, también dentro de sus bucles y de los subdiagramas de `copies`; si no, su id [R104.3]. */
export function diagramLabelOf(diagram: Diagram | undefined, copies: readonly Diagram[] = []): (nodeId: Id, path: readonly Id[]) => string {
  const inner = innerFrom(copies);
  return (nodeId, path) => (diagram && levelAt(diagram, path, inner)?.nodes.find((n) => n.id === nodeId)?.label) ?? nodeId;
}

/** `memory.json` y `memory.md` de una ejecución, sacados de sus eventos [R72.20]. */
export function memoryFiles(events: readonly RunEvent[], labelOf: (nodeId: Id, path: readonly Id[]) => string): { json: string; markdown: string; memory: RunMemory } {
  const memory = memoryFromEvents(events);
  const { text } = renderMemory(memory, { labelOf, full: true });
  const json = `${JSON.stringify({ schemaVersion: MEMORY_FILE_VERSION, ...memory }, null, 2)}\n`;
  return { json, markdown: `# Memoria de la ejecución\n\n${text ?? '(vacía)'}\n`, memory };
}
