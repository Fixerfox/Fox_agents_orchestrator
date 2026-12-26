import { useLayoutEffect, useRef, useState } from 'react';
import type { ProjectApi } from '@orquestador/editor';
import { chatDrafts } from './chatDrafts';
import './drafts.css';

type Confirmation = { count: number; resolve: (proceed: boolean) => void };
const warning = 'Se mantendrán las ejecuciones en segundo plano. Se cerrarán las terminales y se descartarán los borradores sin guardar.';

/** Un único aviso para las dos rutas que recargan la ventana. Cancelar el selector nativo conserva los borradores. */
export function useDraftGuard(api: ProjectApi, returnToChat: () => void) {
  const [pending, setPending] = useState<Confirmation>();
  const ref = useRef<HTMLDialogElement>(null);
  const back = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!pending || !ref.current) return;
    if (ref.current.showModal) ref.current.showModal();
    else ref.current.open = true;
    back.current?.focus();
  }, [pending]);

  const confirmSwitch = async () => {
    const count = chatDrafts(api).entries.size;
    if (!count) return window.confirm(warning + ' ¿Continuar?');
    return new Promise<boolean>(resolve => setPending({ count, resolve }));
  };
  const finish = (proceed: boolean) => {
    setPending(undefined);
    pending?.resolve(proceed);
    if (!proceed) returnToChat();
  };
  const dialog = pending && <dialog className="orq-draft-guard" ref={ref} aria-labelledby="orq-draft-title" aria-describedby="orq-draft-warning"
    onCancel={event => { event.preventDefault(); event.stopPropagation(); finish(false); }}
    onKeyDown={event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
    }}>
    <h3 id="orq-draft-title">{pending.count === 1 ? 'Se perderá 1 borrador del chat' : 'Se perderán ' + pending.count + ' borradores del chat'}</h3>
    <p id="orq-draft-warning">Al cambiar de proyecto se recargará la ventana. {warning}</p>
    <div className="orq-studio-actions">
      <button ref={back} type="button" className="orq-btn orq-btn--primary" onClick={() => finish(false)}>Volver</button>
      <button type="button" className="orq-btn" onClick={() => finish(true)}>Descartar y continuar</button>
    </div>
  </dialog>;
  return { confirmSwitch, dialog };
}
