import { safePreviewPath, type AgentEngine, type PathPolicy } from '@orquestador/core';
import { ProviderAdapter, type ClaudeEnvironment } from './adapter';
import { isSensitivePath } from './assistant-read';
import { ProviderDecider } from './decider';
import type { QueryFn } from './sdk-types';

/** Ambos proveedores comparten políticas y decisiones, con un transporte distinto [R113.2]. */
export function createCodexEngine(env: ClaudeEnvironment, query: QueryFn): AgentEngine {
  return createEngine('codex', env, query);
}

export function createClaudeEngine(env: ClaudeEnvironment, query: QueryFn): AgentEngine {
  return createEngine('claude', env, query);
}

function createEngine(id: 'claude' | 'codex', env: ClaudeEnvironment, query: QueryFn): AgentEngine {
  return {
    id,
    // Las ramas que empiezan a la vez se escalonan para compartir la caché [R109.18].
    sharedCache: id === 'claude',
    adapter: new ProviderAdapter(env, query),
    decider: new ProviderDecider({ query, projectRoot: env.projectRoot, settings: env.settings, apiKey: env.apiKey, ...(env.workFolder ? { workFolder: () => env.workFolder!() } : {}), ...(env.appDataDir ? { appDataDir: env.appDataDir } : {}) }),
  };
}

/** Las rutas que no se enseñan son las mismas que el asistente no puede leer [R56.5]. */
export const claudePathPolicy: PathPolicy = {
  isSensitive: (rel) => isSensitivePath(rel),
  isPreviewable: (rel) => safePreviewPath(rel) && !isSensitivePath(rel),
};
