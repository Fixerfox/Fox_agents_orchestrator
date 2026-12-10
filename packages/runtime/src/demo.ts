import { MockAgent, MockDecider, Orchestrator } from '@orquestador/core';

/**
 * Orquestador de demostración (R20.7): agentes simulados con streaming, herramientas, uso de tokens,
 * una pregunta al usuario (creador) y un evaluador que aprueba en la segunda vuelta.
 */
export function createDemoParts(): { adapter: MockAgent; decider: MockDecider } {
  const delay = 40;
  const agent = (text: string, extra = {}) => ({
    tokens: text.split(/(?<= )/),
    usage: { inputTokens: 120, outputTokens: 40, costUsd: 0.002 },
    latencyMs: delay,
    output: text,
    ...extra,
  });
  const mock = new MockAgent({
    sprites: agent('Sprites creados: personaje.png', {
      tools: [{ tool: 'Write', input: { file: 'personaje.png' }, ok: true, output: 'ok' }],
    }),
    gameplay: agent('Bucle de juego implementado.'),
    sonido: agent('Efectos de sonido preparados.'),
    creador: agent('Borrador listo con el estilo elegido.', {
      asks: [{ question: '¿Qué estilo prefieres?', options: ['Pixel art', 'Vectorial', 'Realista'] }],
    }),
    revisor: agent('Revisión completada.'),
  });
  let rounds = 0;
  const decider = new MockDecider({
    route: (req) => ({ edgeIds: req.candidates.slice(0, 2).map((c) => c.edgeId), reason: 'Se necesitan los dos primeros agentes (demo)' }),
    // Delegado simulado: no llama a ningún modelo [R106.16].
    resolve: async (r) => ({ decision: 'continue', reason: 'La entrega tiene lo que le toca a este paso (demo).', evidence: [`Entrega de «${r.step}»`] }),
    // Observador simulado: apunta la primera señal que reciba, sin llamar a ningún modelo [R105.21].
    observe: async (r) => {
      const seq = Number(/\(evento (\d+)/.exec(r.signals)?.[1]);
      const advice = r.question?.options[0] ? { advice: { option: r.question.options[0], reason: 'Es la opción que menos cambia lo hecho (demo).', evidence: [] } } : {};
      if (!seq) return { findings: [], retire: [], ...advice };
      return { findings: [{ title: 'Algo que mirar en la ejecución (demo)', type: 'diagram', severity: 'medium', what: r.signals.split('\n')[0]!.replace(/^- /, ''), fix: 'Es un ejemplo del Observador simulado.', evidence: [{ seq }] }], retire: [], ...advice };
    },
    judge: () => ({ done: ++rounds % 2 === 0, reason: rounds % 2 === 0 ? 'Cumple lo pedido' : 'Falta pulir' }),
  });
  return { adapter: mock, decider };
}

export function createDemoOrchestrator(): Orchestrator {
  const { adapter, decider } = createDemoParts();
  return new Orchestrator({ getAdapter: () => adapter, decider });
}
