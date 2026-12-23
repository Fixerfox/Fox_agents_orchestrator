import { activeVault, activeQuery } from './state';
import { testConnection } from '@orquestador/claude';
import type { AppSettings } from '@orquestador/core';
import { CHANNELS, type SettingsView } from '@orquestador/editor';
import { StoreError } from '@orquestador/store';
import { UNHANDLED, type HandlerState } from './state';

async function settingsView(h: HandlerState): Promise<SettingsView> {
  return { ...h.settings, apiKeyStored: (await activeVault(h)?.has()) ?? false, ...(h.deps.settings?.recovered ? { recovered: true } : {}), ...(h.deps.appInfo ? { app: h.deps.appInfo } : {}) };
}

export async function handleSettings(h: HandlerState, channel: string, arg: unknown): Promise<unknown> {
  switch (channel) {
    case CHANNELS.getSettings: {
      if (h.deps.settings) h.settings = await h.deps.settings.load();
      return settingsView(h);
    }
    case CHANNELS.saveSettings: {
      if (!h.deps.settings) throw new StoreError('unavailable', 'Los ajustes no están disponibles');
      h.settings = await h.deps.settings.save(arg as AppSettings);
      return settingsView(h);
    }
    case CHANNELS.testConnection: {
      const root = h.root;
      if (!root) throw new StoreError('not-found', 'Abre un proyecto para probar la conexión');
      if (!activeQuery(h)) throw new StoreError('unavailable', 'El motor elegido no está disponible');
      const r = await testConnection({ query: activeQuery(h)!, settings: h.settings, apiKey: await activeVault(h)?.read(), cwd: root });
      return r;
    }
    case CHANNELS.setApiKey: {
      const vault = activeVault(h);
      if (!vault) throw new StoreError('unavailable', 'La clave no se puede guardar en este sistema');
      await vault.set(arg as string);
      return settingsView(h);
    }
    case CHANNELS.clearApiKey: {
      await activeVault(h)?.clear();
      return settingsView(h);
    }
    default:
      return UNHANDLED;
  }
}
