import { useEffect, useState, type ReactNode } from 'react';
import { ImageOff, X } from 'lucide-react';
import { t, type FilePreview, type ProjectApi, type ToolMediaView } from '@orquestador/editor';

/** Pide una imagen de una herramienta; `undefined` mientras carga [R100.7]. */
export function useMedia(api: ProjectApi, runId: string, mediaId: string | undefined): FilePreview | { error: string } | undefined {
  const [state, setState] = useState<FilePreview | { error: string }>();
  useEffect(() => {
    let alive = true;
    setState(undefined);
    if (!mediaId) return;
    void api.previewMedia({ runId, mediaId }).then((r) => alive && setState(r.ok ? r.value : { error: r.error.message }));
    return () => {
      alive = false;
    };
  }, [api, runId, mediaId]);
  return state;
}

/** Fila de miniaturas bajo las herramientas que devolvieron imágenes [R100.8]. */
export function ToolMediaStrip({ media, render }: { media: readonly ToolMediaView[]; render: (m: ToolMediaView) => ReactNode }) {
  if (media.length === 0) return null;
  return (
    <ul className="orq-media" aria-label={t('media.strip', { count: media.length })}>
      {media.map((m, i) => (
        <li key={m.mediaId ?? `skip-${i}`}>{render(m)}</li>
      ))}
    </ul>
  );
}

/** Miniatura de una imagen de herramienta; al pulsarla se abre en grande. Si no se guardó, dice por qué [R100.8]. */
export function MediaThumb({ api, runId, media, onOpen }: { api: ProjectApi; runId: string; media: ToolMediaView; onOpen: (mediaId: string) => void }) {
  const view = useMedia(api, runId, media.mediaId);
  if (!media.mediaId) {
    return (
      <span className="orq-media__skip" role="note">
        <ImageOff size={14} aria-hidden="true" />
        {t(media.skipped === 'limit' ? 'media.skipped.limit' : 'media.skipped.other')}
      </span>
    );
  }
  const src = view && !('error' in view) && view.kind === 'image' ? view.dataUrl : undefined;
  return (
    <button type="button" className="orq-media__thumb" onClick={() => onOpen(media.mediaId!)} title={t('media.open')} aria-label={t('media.open')}>
      {src ? <img src={src} alt={t('media.alt')} /> : <span className="orq-media__wait" aria-hidden="true" />}
    </button>
  );
}

/** La imagen de una herramienta en grande [R100.8]. */
export function MediaLightbox({ api, runId, mediaId, onClose }: { api: ProjectApi; runId: string; mediaId: string; onClose: () => void }) {
  const view = useMedia(api, runId, mediaId);
  return (
    <div
      className="orq-modal orq-modal--center"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="orq-picker orq-media__big" role="dialog" aria-modal="true" aria-label={t('media.alt')}>
        <header className="orq-picker__head">
          <h2>{t('media.alt')}</h2>
          <button type="button" className="orq-icon-btn" aria-label={t('picker.close')} title={t('picker.close')} onClick={onClose} autoFocus>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        {!view ? <p role="status">{t('prev.loading')}</p> : 'error' in view ? <p className="orq-field__error">{view.error}</p> : view.kind === 'image' ? <img className="orq-prev__img" src={view.dataUrl} alt={t('media.alt')} /> : <p>{t('media.tooLarge')}</p>}
      </div>
    </div>
  );
}
