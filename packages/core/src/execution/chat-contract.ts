const types = ['integer','number','string','boolean','object','array'] as const;
export type Contract = Record<string, typeof types[number]>;

export function contract(value: unknown): Contract {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Contrato de salida inválido.');
  const fields = Object.entries(value);
  if (!fields.length || fields.length > 32 || fields.some(([key,type]) =>
    !/^[\p{L}_][\p{L}\p{N}_.-]{0,63}$/u.test(key) || Object.hasOwn(Object.prototype,key) ||
    !types.includes(type))) throw Error('Campo o tipo de salida inválido.');
  return Object.fromEntries(fields);
}

export function mismatch(schema: Contract, outputs: unknown) {
  return Object.entries(schema).filter(([key,type]) => {
    if (!outputs || typeof outputs !== 'object' || !Object.hasOwn(outputs,key)) return true;
    const value = (outputs as Record<string,unknown>)[key];
    switch (type) {
      case 'integer': return !Number.isSafeInteger(value);
      case 'number': return !Number.isFinite(value);
      case 'boolean': return typeof value !== 'boolean';
      case 'string': return typeof value !== 'string' || !value.trim();
      case 'array': return !Array.isArray(value);
      case 'object': return !value || typeof value !== 'object' || Array.isArray(value);
    }
  }).map(([key]) => key);
}

/** Inferir solo lo que el consumidor inmediato seleccionó y tipó expresamente. */
export function inferContract(next: unknown, id: string, remaining: number): Contract | undefined {
  if (!Array.isArray(next) || !next.length || next.length > Math.min(5, remaining)) return;
  const step = next[0];
  if (step?.action !== 'work' || !Array.isArray(step.tasks) || !step.tasks.length || step.tasks.length > 8) return;
  const fields = step.requires?.[id];
  if (!fields) return;
  const selected = new Set<string>();
  for (const consumer of step.tasks) {
    if (!Array.isArray(consumer?.inputs)) return;
    for (const input of consumer.inputs) {
      if (input?.taskId !== id) continue;
      if (!Array.isArray(input.outputs) || !input.outputs.length) return;
      for (const key of input.outputs) {
        if (typeof key !== 'string' || !Object.hasOwn(fields,key)) return;
        selected.add(key);
      }
    }
  }
  if (!selected.size || selected.size !== Object.keys(fields).length) return;
  try { return contract(fields); } catch { return; }
}
