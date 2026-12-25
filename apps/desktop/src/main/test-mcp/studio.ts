import { CHANNELS, type StudioRequest, type StudioView } from '@orquestador/editor';
import type { TestTool, ToolParam } from './protocol';
import type { TestHost } from './tools';

const string = (description: string, optional = false): ToolParam => ({ type: 'string', description, optional });
const number = (description: string): ToolParam => ({ type: 'number', description, optional: true });
const global: ToolParam = { type: 'boolean', description: 'true para destino global, false para el proyecto' };

function summary({ chat, pending }: StudioView) {
  if (!chat) return { status: 'idle' };
  return {
    id: chat.id, status: chat.status, tokens: chat.tokens, coordination: chat.coordination, ...(chat.usage ? { usage: chat.usage } : {}), limits: chat.limits, turnStart: chat.turnStart ?? 0,
    checkpoint: chat.checkpoint, message: chat.messages.at(-1), pending: pending ?? [],
    rounds: chat.rounds.map(({ anticipated, runId, state, status, verification, reason, unavailableModels, guidance, closedTasks, activity, tasks, records }) => ({
      anticipated, runId, state, status, verification, reason, unavailableModels, guidance, closedTasks, recordCount: records.length,
      tasks: tasks?.map(({ id, agentId, task, parent, depth, dependsOn, inputs, requiredMcp, temporary, difficulty, rationale, reviewOf, retryOf, evidence, after, waitFor, writes, effort, profile }) =>
        ({ id, agentId, task, parent, depth, dependsOn, inputs, requiredMcp, temporary, difficulty, rationale, reviewOf, retryOf, evidence, after, waitFor, writes, effort, stage: activity?.[id]?.stage, model: profile?.model })),
    })),
  };
}

export async function checkSaved(host: TestHost) {
  const state = await host.renderer('app_state', {}, 10000) as { dirty?: boolean };
  if (state.dirty) throw new Error('Guarda el diagrama antes de cambiar de proyecto.');
}

/** Estas herramientas solo están disponibles en el servidor de pruebas. */
export function studioTools(host: TestHost): TestTool[] {
  const request = async (payload: StudioRequest) => {
    const result = await host.invoke(CHANNELS.studio, payload);
    if (!result.ok) throw new Error(result.error.message);
    return result.value as StudioView;
  };
  const change = async (target: StudioRequest) => {
    await checkSaved(host);
    const result = await request(target);
    await host.reload();
    const name = result.projects.find(p => p.current)?.name;
    if (name) {
      for (let i = 0; i < 100; i++) {
        const current = await host.renderer('app_state', {}, 10000) as { project?: string };
        if (current.project === name) return result;
        await host.sleep(50);
      }
      throw new Error('El proyecto cambió, pero la interfaz aún no lo ha cargado.');
    }
    return result;
  };
  const tools: TestTool[] = [];
  function add(name: string, description: string, params: Record<string, ToolParam>, run: (args: Record<string, unknown>) => Promise<unknown>) {
    tools.push({ name, description, params, run: async args => ({ text: await run(args) }) });
  }
  add('project_recall', 'Recuerdos automáticos del proyecto actual, sus orígenes y destinatarios.', {}, async () => (await request({ action: 'recall' })).recall);
  add('studio_overview', 'Proyectos abiertos, ejecuciones, versiones, recursos, contexto y roles del ámbito actual.', {}, () => request({ action: 'overview' }));
  add('studio_global', 'Abre la biblioteca global y recarga la ventana.', {}, () => change({ action: 'global' }));
  add('studio_switch', 'Cambia de proyecto y recarga la ventana. Para crear o abrir una carpeta usa open_project.', { id: string('Identificador de studio_overview') }, a => change({ action: 'switch', id: String(a['id']) }));
  add('studio_publish', 'Publica la siguiente versión desde la biblioteca global.', {}, () => request({ action: 'publish' }));
  add('studio_configure', 'Sustituye la configuración del proyecto. Usa studio_overview para conservar los valores actuales.', {
    config: { type: 'object', description: '{context: texto, version: número (0 = actual), roles: [[idGlobal,idSustituto], ...]}' },
  }, a => request({ action: 'configure', config: a['config'] as NonNullable<StudioView['config']> }));
  add('studio_copy', 'Copia un recurso al otro ámbito, sin sobrescribir.', {
    kind: string('agents, diagrams, templates, skills o contexts'), id: string('Id del recurso'), global,
  }, a => request({ action: 'copy', kind: a['kind'] as Extract<StudioRequest, { action: 'copy' }>['kind'], id: String(a['id']), global: a['global'] === true }));
  add('team_context', 'Lee el contexto si se omite text. Por defecto añade. replace con texto vacío borra. Sin chatId, run prepara el siguiente objetivo.', {
    scope: string('project o run'), agentId: string('Omitir para todo el equipo', true), chatId: string('Id de la conversación en aprobación o pregunta', true),
    text: string('Texto que se guardará', true), replace: { type: 'boolean', optional: true, description: 'Sustituir en vez de añadir' },
  }, async a => {
    const scope = a['scope'];
    if (scope !== 'project' && scope !== 'run') throw new Error('Ámbito de contexto desconocido.');
    const { contextText } = await request({ ...a, action: 'context', scope });
    return { contextText };
  });
  add('team_start', 'Envía un mensaje al proyecto. Con chatId continúa el hilo. Sin equipo explícito usa el catálogo y pide aprobación para escrituras o decisiones importantes.', {
    goal: string('Mensaje'), chatId: string('Id del último chat para continuar tras recibir respuesta', true),
    allowed: { type: 'string[]', optional: true, description: 'Limita el catálogo a estos agentes. Al indicarlo se pide aprobación por tanda salvo modo explícito.' },
    mode: string('assisted, guided o auto', true), parallel: number('1 a 8, por defecto 3'), depth: number('0 a 5, por defecto 2'),
    profile: string('economy, balanced, quality, exhaustive o custom', true),
    simpleModel: string('Modelo para tareas sencillas', true), complexModel: string('Modelo para tareas complejas', true),
    rounds: number('1 a 8, por defecto 5'), tokens: number('Opcional, de 100 a 5000000. Sin límite si se omite.'),
  }, async a => summary(await request({ action: 'start', goal: String(a['goal']), ...(a['chatId'] !== undefined ? { chatId: String(a['chatId']) } : {}), limits: {
    ...(a['profile'] !== undefined ? { profile: String(a['profile']) as 'economy' | 'balanced' | 'quality' | 'exhaustive' | 'custom' } : {}),
    ...(a['simpleModel'] !== undefined ? { simpleModel: String(a['simpleModel']) } : {}),
    ...(a['complexModel'] !== undefined ? { complexModel: String(a['complexModel']) } : {}),
    ...(a['allowed'] !== undefined ? { allowed: a['allowed'] as string[] } : {}),
    mode: (a['mode'] ?? (a['allowed'] === undefined ? 'guided' : 'assisted')) as 'assisted' | 'guided' | 'auto',
    parallel: Number(a['parallel'] ?? 3), depth: Number(a['depth'] ?? 2), rounds: Number(a['rounds'] ?? 5), ...(a['tokens'] !== undefined ? { tokens: a['tokens'] as number } : {}),
  } })));
  add('team_status', 'Estado, respuesta, tareas, consumo del encargo por función, preguntas y ejecuciones. La entrada ya incluye la caché.', {}, async () => summary(await request({ action: 'team' })));
  add('team_history', 'Conversaciones del proyecto activo, de más reciente a más antigua.', {}, async () => (await request({ action: 'history' })).chats ?? []);
  add('team_select', 'Selecciona un chat del proyecto sin iniciar trabajo.', { id: string('Identificador de team_history') },
    async a => summary(await request({ action: 'selectChat', id: String(a['id']) })));
  add('team_control', 'Controla la conversación actual.', { action: string('approve, pause, resume o cancel') }, async a => {
    const action = a['action'];
    if (action !== 'approve' && action !== 'pause' && action !== 'resume' && action !== 'cancel') throw new Error('Acción de equipo desconocida.');
    return summary(await request({ action }));
  });
  add('team_guide', 'Dirige una indicación al siguiente turno de una tarea en curso. Consulta guidance para comprobar la entrega.', {
    chatId: string('Conversación'), runId: string('Ejecución'), taskId: string('Tarea'), text: string('Indicación para el agente'),
  }, async a => summary(await request({ action: 'guide', chatId: String(a['chatId']), runId: String(a['runId']), taskId: String(a['taskId']), text: String(a['text']) })));
  add('team_reply', 'Envía una indicación durante el trabajo o responde a una pregunta de un agente.', {
    text: string('Respuesta'), chatId: string('Id del chat en curso', true), questionId: string('Obligatorio si responde a un agente', true),
  }, async a => summary(await request({ ...a, action: 'reply', text: String(a['text']) })));
  add('team_save', 'Guarda el trabajo como diagrama reutilizable.', { name: string('Nombre del flujo'), global }, a => request({ action: 'save', name: String(a['name']), global: a['global'] === true }));
  add('team_wait', 'Espera hasta una pregunta, aprobación, pausa, cambio de chat o fin.', { timeoutMs: number('De 1 a 600000 ms, por defecto 60000') }, async a => {
    const limit = Math.max(1, Math.min(Number(a['timeoutMs'] ?? 60000), 600000));
    const deadline = Date.now() + limit;
    let id: string | undefined;
    for (let waited = 0; ; ) {
      const current = summary(await request({ action: 'team' }));
      if (!('id' in current)) return id ? { status: 'changed' } : current;
      if (id && current.id !== id) return { status: 'changed' };
      if (!['planning', 'running'].includes(current.status) || current.pending?.length) return current;
      id = current.id;
      const delay = Math.min(500, limit - waited, deadline - Date.now());
      if (delay <= 0) return { ...current, timedOut: true };
      await host.sleep(delay);
      waited += delay;
    }
  });
  add('run_records', 'Registros JSON de una ejecución de equipo o diagrama, en orden.', {
    runId: string('Ejecución'), taskId: string('Filtrar por nodo', true), offset: number('Índice inicial, desde cero'), limit: number('Tamaño de página de 1 a 100, por defecto 25'),
  }, async a => {
    const offset = Number(a['offset'] ?? 0);
    const limit = Number(a['limit'] ?? 25);
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Paginación no válida.');
    const view = await request({ action: 'records', id: String(a['runId']) });
    const records = (view.records ?? []).filter(r => a['taskId'] === undefined || r.taskId === a['taskId']);
    return { total: records.length, next: offset + limit < records.length ? offset + limit : null, records: records.slice(offset, offset + limit) };
  });
  return tools;
}
