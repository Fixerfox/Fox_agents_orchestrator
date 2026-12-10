import { Eye } from 'lucide-react';
import type { ObserverAdvice } from '@orquestador/core';
import { t } from '@orquestador/editor';
import { EvidenceList } from './ObservationsTab';

/** «Opinión del Observador» junto a la pregunta: recomienda y dice por qué, pero responde la persona [R105.11]. */
export function AdviceBox({ advice }: { advice: ObserverAdvice }) {
  return (
    <div className="orq-delegate__by" role="note" aria-label={t('obs.advice')}>
      <p>
        <Eye size={14} aria-hidden="true" /> <strong>{t('obs.advice')}</strong>
      </p>
      <p>{t('obs.advice.option', { option: advice.option })}</p>
      <p>{advice.reason}</p>
      {advice.evidence.length > 0 && <EvidenceList items={advice.evidence} />}
      <p className="orq-hint">{t('obs.advice.hint')}</p>
    </div>
  );
}
