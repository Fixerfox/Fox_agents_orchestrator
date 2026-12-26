import { computeProblems, getLevel, t, type ProjectApi } from '@orquestador/editor';
import type { Diagram } from '@orquestador/core';

export interface LaunchProblem {
  severity: 'error' | 'warning';
  message: string;
  location: string;
  diagramId: string;
  path: string[];
  nodeId?: string;
}

/** Los problemas del editor, ubicados en el documento y nivel que se pueden abrir [R222.1][R222.2]. */
export async function launchProblems(root: Diagram, api: ProjectApi, sharedFans: boolean): Promise<LaunchProblem[]> {
  const issues: LaunchProblem[] = [];
  const loaded = new Map<string, Diagram | undefined>();
  const visited = new Set<string>();
  type Target = Pick<LaunchProblem, 'diagramId' | 'path' | 'nodeId'>;
  const walk = async (diagram: Diagram, names: string[], stack: string[], depth: number, pinned?: Target) => {
    // Varias referencias al mismo documento reutilizan el primer recorrido equivalente. La profundidad
    // importa para el límite de anidación y las referencias fijadas tienen otro destino de corrección.
    const key = JSON.stringify([diagram.id, depth, !!pinned]);
    if (visited.has(key)) return;
    visited.add(key);
    const { all } = computeProblems(diagram, [], { sharedFans, launch: true });
    const add = (target: Target, location: string[], message: string, severity: LaunchProblem['severity'] = 'error') =>
      issues.push({ ...(pinned ?? target), severity, location: location.filter(Boolean).join(' › '), message: pinned ? message + ' ' + t('rundlg.pinned') : message });
    for (const p of all) {
      const node = getLevel(diagram, p.path).nodes.find(n => n.id === p.nodeId);
      add({ diagramId: diagram.id, path: p.path, ...(node ? { nodeId: node.id } : {}) }, [...names, p.where, node?.label ?? node?.id ?? ''], p.message, p.severity);
    }
    // El motor valida los bucles en validateDiagram. Aquí solo se resuelven enlaces entre documentos.
    const visit = async (level: Diagram, path: string[], trail: string[]) => {
      for (const n of level.nodes) {
        const ref = n.kind === 'subdiagram' && n.subdiagram?.templateId ? n.subdiagram : undefined;
        if (!ref && !(n.kind === 'loop' && n.loop)) continue;
        const target = { diagramId: diagram.id, path, nodeId: n.id };
        const here = [...trail, n.label ?? n.id];
        const childDepth = depth + path.length + 1;
        if (childDepth > 8) add(target, here, t('rundlg.depth'));
        else if (!ref) await visit(n.loop!.body, [...path, n.id], here);
        else if (stack.includes(ref.templateId)) add(target, here, t('rundlg.recursive', { name: ref.templateId }));
        else {
          if (!loaded.has(ref.templateId)) {
            const result = await api.loadDiagram(ref.templateId);
            loaded.set(ref.templateId, result.ok ? result.value : undefined);
          }
          const child = loaded.get(ref.templateId);
          if (!child) add(target, here, t('rundlg.noTemplate', { name: ref.templateId }));
          else {
            // El runtime resuelve la copia guardada por id. Una versión fijada se corrige desde su referencia.
            const locked = ref.version !== 'latest';
            const name = locked ? `${child.name} (v${ref.version})` : child.name;
            await walk(child, here.at(-1) === name ? here : [...here, name], [...stack, child.id], childDepth, pinned ?? (locked ? target : undefined));
          }
        }
      }
    };
    await visit(diagram, [], names);
  };
  await walk(root, [root.name], [root.id], 0);
  return issues.sort((a, b) => Number(a.severity === 'warning') - Number(b.severity === 'warning'));
}
