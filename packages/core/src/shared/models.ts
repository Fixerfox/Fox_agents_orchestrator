/** Modelos que se pueden asignar a un agente. */
export const MODELS = [
  { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5' },
  { id: 'claude-opus-5-5', name: 'Opus 5.5' },
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5' },
  { id: 'codex-default', name: 'Codex (automático)' },
  { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra' },
  { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
  { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra' },
  { id: 'gpt-5.4', name: 'GPT-5.4' },
  { id: 'gpt-5.4-mini', name: 'GPT-5.4 mini' },
  { id: 'gpt-5.3-codex', name: 'GPT-5.3 Codex' },
] as const;

export const DEFAULT_MODEL = 'claude-sonnet-5-5';

export const modelsFor = (engine: string) => MODELS.filter(m => engine === 'simulated' || m.id.startsWith('claude-') === (engine === 'claude'));

export function modelFor(engine: string, model?: string, fallback?: string): string {
  const valid = (id?: string) => modelsFor(engine).some(m => m.id === id);
  return model && valid(model) ? model : fallback && valid(fallback) ? fallback : engine === 'codex' ? 'codex-default' : DEFAULT_MODEL;
}
