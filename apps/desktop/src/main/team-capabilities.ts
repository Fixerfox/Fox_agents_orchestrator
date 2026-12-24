import { TEAM_PLANNER } from '@orquestador/core';

export function teamInstructions(engine: string) {
  if (engine !== 'codex') return TEAM_PLANNER;
  return TEAM_PLANNER + '\nCapacidades reales del adaptador Codex: lectura, búsqueda y según permisos escritura. Sin shell, intérprete de código ni navegador nativos. Solo delega ejecución de código, builds o pruebas dinámicas si hay un MCP específico para ello y lo asignas. En otro caso encarga verificaciones estáticas y cálculos manuales explícitos, sin exigir ejecutar pruebas, y señala por separado lo pendiente de verificación externa. Si la persona exige ejecución y falta capacidad, informa del bloqueo. No presentes una simulación como prueba ejecutada.';
}
