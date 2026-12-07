import { useState } from 'react';
import { Box, Image as ImageIcon } from 'lucide-react';
import type { RunEvent } from '@orquestador/core';
import { filesByStep, galleryItems, t, type GalleryItem, type ProjectApi } from '@orquestador/editor';
import { PreviewDialog, PreviewThumb } from './Preview';
import { MediaLightbox, MediaThumb } from './ToolMedia';

interface Props {
  api: ProjectApi;
  runId: string;
  events: readonly RunEvent[];
  /** Solo lo de un paso (su pestaña); sin él, toda la ejecución. */
  stepKey?: string | undefined;
  /** Nombre de un paso por su clave `ruta/id`. */
  labelOf: (key: string) => string;
}

const nameOf = (path: string) => path.split('/').pop() ?? path;

/**
 * Galería: imágenes y modelos 3D de los archivos de los pasos y de las herramientas, en orden de llegada. Cada uno dice
 * de qué paso es y de dónde sale, y se abre en grande (el visor 3D, si es un modelo) [R100.9].
 */
export function Gallery({ api, runId, events, stepKey, labelOf }: Props) {
  const items = galleryItems(events, stepKey);
  const [file, setFile] = useState<{ key: string; path: string }>();
  const [media, setMedia] = useState<string>();
  if (items.length === 0) return <p className="orq-hint">{t('gallery.empty')}</p>;
  const origin = (it: GalleryItem) => (it.kind === 'file' ? t('gallery.file') : it.tool);
  return (
    <>
      <ul className="orq-gallery" aria-label={t('gallery.title')}>
        {items.map((it, i) => (
          <li key={i} className={`orq-gallery__item is-${it.kind === 'file' ? it.type : 'image'}`}>
            {it.kind === 'file' ? (
              <button type="button" className="orq-gallery__open" aria-label={t('gallery.open', { name: nameOf(it.path) })} title={it.path} onClick={() => setFile({ key: it.key, path: it.path })}>
                <span className="orq-gallery__thumb">
                  <PreviewThumb api={api} runId={runId} stepKey={it.key} path={it.path} />
                </span>
              </button>
            ) : (
              <span className="orq-gallery__thumb">
                <MediaThumb api={api} runId={runId} media={{ mime: it.mime, size: it.size, mediaId: it.mediaId }} onOpen={setMedia} />
              </span>
            )}
            <span className="orq-gallery__caption">
              {it.kind === 'file' && it.type === 'model' ? <Box size={12} aria-label={t('viewer.title')} /> : <ImageIcon size={12} aria-hidden="true" />}
              <span className="orq-gallery__name">{it.kind === 'file' ? nameOf(it.path) : it.tool}</span>
              <span className="orq-hint">
                {stepKey === undefined ? `${labelOf(it.key)} · ` : ''}
                {origin(it)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {file && (
        <PreviewDialog
          api={api}
          runId={runId}
          stepKey={file.key}
          label={labelOf(file.key)}
          files={filesByStep(events)[file.key] ?? [{ path: file.path }]}
          initial={file.path}
          onClose={() => setFile(undefined)}
        />
      )}
      {media && <MediaLightbox api={api} runId={runId} mediaId={media} onClose={() => setMedia(undefined)} />}
    </>
  );
}
