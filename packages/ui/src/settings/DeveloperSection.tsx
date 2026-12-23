import { modelsFor, OBSERVER_MAX_RANGE, observerMax, observerModel, type AppSettings } from '@orquestador/core';
import { t } from '@orquestador/editor';
import { Row } from './SettingsParts';

/** «Modo desarrollador»: apagado por defecto; al activarlo, cómo trabaja el Observador [R105.1]. */
export function DeveloperSection({ draft, errors, set }: { draft: AppSettings; errors: Record<string, string>; set: (patch: Partial<AppSettings>) => void }) {
  return (
    <div className="orq-setrows">
      <Row id="set-dev-mode" label={t('settings.dev.mode')} hint={t('settings.dev.mode.hint')} error={errors['developerMode']}>
        <input id="set-dev-mode" type="checkbox" className="orq-toggle" checked={draft.developerMode === true} onChange={(e) => set({ developerMode: e.target.checked })} />
      </Row>
      {draft.developerMode && (
        <>
          <Row id="set-dev-model" label={t('settings.dev.model')} error={errors['observerModel']}>
            <select id="set-dev-model" value={observerModel(draft)} onChange={(e) => set({ observerModel: e.target.value })}>
              {modelsFor(draft.engine).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Row>
          <Row id="set-dev-max" label={t('settings.dev.max')} hint={t('settings.dev.max.hint')} error={errors['observerMax']}>
            <input id="set-dev-max" type="number" min={OBSERVER_MAX_RANGE[0]} max={OBSERVER_MAX_RANGE[1]} value={observerMax(draft)} onChange={(e) => set({ observerMax: Number(e.target.value) })} />
          </Row>
          <Row id="set-dev-code" label={t('settings.dev.code')} hint={t('settings.dev.code.hint')} error={errors['orchestratorCode']}>
            <input id="set-dev-code" type="text" value={draft.orchestratorCode ?? ''} maxLength={1000} spellCheck={false} onChange={(e) => set({ orchestratorCode: e.target.value })} />
          </Row>
        </>
      )}
    </div>
  );
}
