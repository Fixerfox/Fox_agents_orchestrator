import { containsSecrets, handoffOf, type TeamTask } from '@orquestador/core';

/** El comparador vive solo durante la tanda. No devuelve valores, claves ni motivos de discrepancia. */
export function privateComparison(tasks: TeamTask[], agents: { id: string; instructions: string }[],
  read: (id: string, instructions: string) => string | undefined) {
  const sources = new Map<string, { owner: string; entries: [string, unknown][] }>();
  for (const task of tasks) {
    if (task.profile?.permission !== 'readonly' || task.temporary || task.requiredMcp || task.dependsOn.length ||
        task.reviewOf || task.retryOf || task.parent) continue;
    const owner = agents.find(a => a.id === task.agentId);
    if (!owner) continue;
    const raw = read(owner.id, owner.instructions);
    if (!raw || raw.length > 12000 || containsSecrets(raw)) continue;
    try {
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
      const entries = Object.entries(data);
      // Solo un objeto plano de enteros o booleanos. La representación canónica excluye claves repetidas.
      if (!entries.length || entries.length > 32 || entries.some(([k,v]) => !/^[a-zA-Z]\w{0,63}$/.test(k) ||
          /secret|password|token|key|clave|auth/i.test(k) ||
          /(?:^|_)pin(?:_|$|\d)/i.test(k.replace(/([a-z])([A-Z])/g, '$1_$2').replace(/PIN([A-Z][a-z])/g, 'PIN_$1')) || !(Number.isSafeInteger(v) || typeof v === 'boolean')) ||
          raw.replace(/\s/g,'') !== JSON.stringify(data)) continue;
      sources.set(task.id, { owner: owner.id, entries });
    } catch { continue; }
  }
  return (node: string, agent: string, text: string) => {
    const source = sources.get(node);
    if (!source || agent !== source.owner) return false;
    const output = handoffOf(text)?.['outputs'];
    if (!output || typeof output !== 'object' || Array.isArray(output)) return false;
    return Object.keys(output).length === source.entries.length && source.entries.every(([k,v]) =>
      Object.hasOwn(output,k) && (output as Record<string,unknown>)[k] === v);
  };
}
