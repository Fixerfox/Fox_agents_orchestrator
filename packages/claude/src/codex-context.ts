type Tool = { name: string; description?: string; inputSchema?: unknown };

export function toolCatalog(tools: Tool[]) {
  const full = JSON.stringify(tools);
  const deferred = new Map<string, Tool>();
  if (full.length < 24000) return { text: full, deferred };
  const index = tools.map(tool => {
    if (!('inputSchema' in tool)) return tool;
    deferred.set(tool.name, tool);
    return { name: tool.name, description: tool.description?.slice(0, 130) };
  });
  const text = deferred.size ? 'Antes de usar herramientas MCP externas consulta sus esquemas completos con action=DescribeTools y value serializado {"names":["nombre"]}, hasta 6 por vez. Reutiliza los contratos del hilo. ' + JSON.stringify(index) : full;
  return { text, deferred };
}

export function describeTools(deferred: Map<string, Tool>, names: unknown) {
  if (!Array.isArray(names) || !names.length || names.length > 6 || names.some(n => !deferred.has(n)))
    return 'Consulta de 1 a 6 nombres exactos del catálogo.';
  return JSON.stringify([...new Set(names)].map(n => deferred.get(n)));
}
