import { PERMISSION_LEVELS, containsSecrets, modelsFor } from '../shared';
import type { TeamAgent, TeamChat, TeamRound, TeamTask } from './team';

export const strategyPrompt = `Decide en cada turno. Con datos suficientes usa answer antes de ejecutar tandas y finish solo después. Conserva exactamente claves, unidades, orden y formato del usuario. La longitud por sí sola no justifica delegar. Delega solo si aporta acceso, capacidad, contraste solicitado o reducción concreta de riesgo. Si basta con razonar sobre información disponible, responde directamente, incluso en cálculos simples, salvo que te pidan delegar. Para archivos, operaciones reales o datos nuevos usa especialistas. Agrupa solo tareas independientes, evita escrituras concurrentes sobre los mismos archivos. Si falta una especialidad y hay una base compatible, propón temporary. No inventes capacidades.
En perfil exhaustive exige evidencias y contraste independiente con reviewOf si hay otro especialista apto. En economy prioriza operaciones locales y evita trabajo redundante. En quality profundiza en riesgos. En cada tarea incluye difficulty ("simple" para extracción o formato, "normal" para trabajo habitual, "complex" para arquitectura, incertidumbre, alto impacto o varias restricciones) y rationale (una frase concreta sobre la elección). Para simple y complex usa el modelo indicado en limits.simpleModel o limits.complexModel si existe. De lo contrario puedes indicar model de un agente permitido del mismo motor si aporta una ventaja clara. Ante dudas omite model para conservar el del agente.
En reviewOptions, extra son capacidades distintas, no pruebas. Si puedes validar sin riesgo, hazlo tú. Elige por ventaja relevante (requiredSkill o requiredMcp del revisor) o método independiente, no por nombre o modelo. En next solo para una revisión opcional sin riesgo puedes incluir en la tarea unlessChecks:["id"] para reconsiderar si ya pasaron esos controles del motor (type:campo solo comprueba el tipo contratado, nunca el valor). Nunca para contraste solicitado o exhaustivo.
Cuando haya riesgo, dudas, discrepancias o petición de contraste, encarga una segunda opinión a otro especialista de solo lectura en la siguiente tanda con reviewOf:"t1" e inputs del resultado a revisar. Pide derivar desde las fuentes por otra vía y devolver solo diferencias localizadas en issues con evidencia, valor observado y esperado. Si ya hubo contraste suficiente no repitas revisiones rutinarias. Revisa solo el cambio o la discrepancia pendiente. Si discrepan, explica cómo se resuelve en el mensaje final e incluye resolution con la conclusión, o pregunta al usuario.
Los modelos de unavailableModels quedan excluidos del encargo. Si falla el modelo indicado en limits, vuelve al modelo base del agente y conserva la dificultad. Si hay recovery, la tanda anterior no es válida. Usa ask si necesitas ayuda o work para sustituir cada tarea indicada con retryOf, rationale y otro agente, modelo o método concreto. Conserva los MCP obligatorios. No copies salidas fallidas. No reutilices el intento rechazado ni repitas efectos externos sin comprobar su estado.`;

export function recoveryFor(chat: TeamChat): TeamRound | undefined {
  const turns = chat.rounds.slice(chat.turnStart ?? 0);
  const last = turns.at(-1);
  if (!last || !['failed','succeeded'].includes(last.status) ||
      (last.status === 'succeeded' && last.verification?.status !== 'unmet') ||
      turns.some(r => r.tasks.some(t => t.retryOf)) ||
      turns.length >= chat.limits.rounds || (chat.limits.tokens !== undefined && chat.tokens >= chat.limits.tokens)) return;
  return last;
}

type Choice = Record<string, unknown>;
export function assignStrategy(task: TeamTask, raw: Choice, chat: TeamChat, agents: TeamAgent[], previous: Map<string, TeamTask>, failed?: TeamRound) {
  const agent = task.profile!;
  const level = raw['difficulty'] ?? 'normal';
  if (level !== 'simple' && level !== 'normal' && level !== 'complex') throw new Error('Dificultad desconocida.');
  if (raw['difficulty'] != null) task.difficulty = level;
  const why = raw['rationale'];
  if (why != null) {
    if (typeof why !== 'string' || !why.trim() || why.length > 500 || containsSecrets(why)) throw new Error('Motivo de delegación no válido.');
    task.rationale = why.trim();
  }
  const profile = chat.limits.profile ?? 'balanced';
  const retrying = !!raw['retryOf'] && profile !== 'custom';
  const elevated = retrying || (level === 'normal' && (profile === 'quality' || profile === 'exhaustive'));
  const fixed = elevated || level === 'complex' ? chat.limits.complexModel : level === 'simple' ? chat.limits.simpleModel : undefined;
  if (agent.engine === 'codex') {
    if (profile === 'exhaustive') task.effort = 'xhigh';
    else if (retrying || profile === 'quality') task.effort = 'high';
    else if (profile === 'economy') task.effort = level === 'simple' ? 'low' : level === 'complex' ? 'high' : 'medium';
  }
  const unavailable = new Set(chat.rounds.slice(chat.turnStart ?? 0).flatMap(r => r.unavailableModels ?? []));
  const selected = elevated && fixed ? fixed : raw['model'] ?? fixed;
  if (selected !== undefined && typeof selected !== 'string') throw new Error('Modelo no válido.');
  if ((fixed && unavailable.has(fixed)) || (typeof selected === 'string' && unavailable.has(selected))) {
    if (!agent.model || unavailable.has(agent.model)) throw new Error('Elige un especialista con un modelo disponible.');
    task.rationale = [task.rationale, 'Modelo no disponible. Se usa el de la ficha del agente.'].filter(Boolean).join(' ');
  } else if (selected != null && (selected !== agent.model || fixed !== undefined)) {
    if ((level === 'normal' && !elevated) || typeof selected !== 'string' || !agent.engine || agent.engine === 'simulated' ||
        !modelsFor(agent.engine).some(m => m.id === selected) ||
        (fixed ? selected !== fixed : !agents.some(a => chat.limits.allowed.includes(a.id) && a.engine === agent.engine && a.model === selected))) {
      throw new Error('Modelo fuera de la selección permitida para esta dificultad.');
    }
    task.model = selected;
    agent.model = selected;
  }
  if (agent.model && unavailable.has(agent.model)) throw new Error('Elige un especialista con un modelo disponible.');
  const retry = raw['retryOf'];
  if (failed || retry != null) {
    const source = failed?.tasks.find(t => t.id === retry);
    if (!source?.profile || !task.rationale) throw new Error('Identifica la tarea fallida y explica la nueva estrategia.');
    if (PERMISSION_LEVELS.indexOf(agent.permission) > PERMISSION_LEVELS.indexOf(source.profile.permission) ||
        (source.requiredMcp && source.requiredMcp !== task.requiredMcp)) throw new Error('La recuperación cambia los permisos o pierde el MCP requerido.');
    if (source.agentId === task.agentId && source.profile.model === agent.model &&
        source.task.trim().toLowerCase() === task.task.toLowerCase() && source.temporary?.instructions === task.temporary?.instructions) {
      throw new Error('La nueva estrategia repite el intento fallido.');
    }
    task.retryOf = source.id;
    if (source.requiredSkill && raw['requiredSkill'] !== source.requiredSkill) throw new Error('Falta la skill de la revisión original.');
    if (source.reviewOf && raw['reviewOf'] !== source.reviewOf) throw new Error('Falta repetir la segunda opinión.');
    if (source.parent && task.parent !== source.parent) throw new Error('No se puede perder el responsable de la subtarea.');
    if (source.inputs) {
      if (!task.inputs) task.inputs = structuredClone(source.inputs);
      for (const input of task.inputs) {
        const original = source.inputs.find(i => i.taskId === input.taskId);
        if (!original || (original.outputs && (!input.outputs || input.outputs.some(k => !original.outputs!.includes(k))))) {
          throw new Error('La recuperación amplía una entrega restringida.');
        }
      }
    } else if (raw['dependsOn'] == null && !task.inputs) {
      task.dependsOn = source.dependsOn.filter(id => !source.after?.some(a => a.taskId === id));
    }
    for (const input of task.inputs ?? []) if (!task.dependsOn.includes(input.taskId)) task.dependsOn.push(input.taskId);
  }
  const review = raw['reviewOf'];
  const skill = raw['requiredSkill'];
  if (skill != null) {
    if (!review || typeof skill !== 'string' || !skill.trim() || !agent.skills.includes(skill))
      throw new Error('La revisión requiere una skill habilitada en ese agente.');
    task.requiredSkill = skill;
  }
  if (review != null) {
    const source = typeof review === 'string' && previous.get(review);
    if (!source || source.agentId === agent.id || agent.permission !== 'readonly') throw new Error('La segunda opinión exige otro agente de solo lectura y una entrega anterior.');
    task.reviewOf = source.id;
    task.inputs ??= [{ taskId: source.id }];
    if (!task.inputs.some(i => i.taskId === source.id)) throw new Error('Falta la entrega que se debe revisar.');
    if (!task.dependsOn.includes(source.id)) task.dependsOn.push(source.id);
  }
  if (task.dependsOn.length > 64) throw new Error('Demasiadas dependencias.');
}

export function validateRecovery(tasks: TeamTask[], failed: TeamRound) {
  if (tasks.length !== failed.tasks.length || failed.tasks.some(t => !tasks.some(s => s.retryOf === t.id))) {
    throw new Error('La recuperación debe cubrir la tanda rechazada sin duplicar intentos.');
  }
  return failed.records.some(e => e.kind === 'action' || e.kind === 'artifact') ||
    [...failed.tasks, ...tasks].some(t => t.requiredMcp || t.profile?.permission !== 'readonly' || t.dependsOn.length || t.temporary);
}
