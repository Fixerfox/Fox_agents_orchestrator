import { useEffect, useState } from 'react';
import type { StudioCall } from './StudioPanel';

type Member = { id: string; name: string };
export const wantsContext = (text: string) => /^(?:oye[, ]+)?(?:por favor[, ]+)?(?:(?:guarda(?:r|me)?|añade|actualiza)\b[^\n:]{0,90}\bcontexto\b|(?:recuerda|memoriza)\b)/i.test(text.trim());

function suggested(text: string, agents: Member[]) {
  const match = /^([^:\n]+)[:\n]([\s\S]*)$/.exec(text);
  const target = (match?.[1] ?? text).toLowerCase();
  const matches = agents.filter(a => [a.name,a.id].some(name => target.split(/[,;]+/).some(part => (' ' + part.trim() + ' ').includes(' ' + name.toLowerCase() + ' '))));
  return {
    scope: /proyecto/i.test(target) ? 'project' as const : 'run' as const,
    id: /\b(todos|equipo)\b/i.test(target) ? '*' : matches.length === 1 ? matches[0]!.id : '',
    text: match ? match[2]!.trim() : text,
  };
}

export function ChatContext({ agents, call, initial, chatId, runLocked, close }: {
  agents: Member[]; call: StudioCall; initial: string; chatId?: string; runLocked?: string; close: (notice?: string) => void;
}) {
  const proposal = suggested(initial, agents);
  const [scope, choose] = useState<'project' | 'run'>(proposal.scope);
  const [target, select] = useState(proposal.id);
  const [text, write] = useState(proposal.text);
  const [previous, show] = useState<string>();
  const [busy, setBusy] = useState(false);
  const locked = !!runLocked && scope === 'run';
  const request = { action: 'context' as const, scope, ...(target !== '*' ? { agentId: target } : {}), ...(chatId ? { chatId } : {}) };
  useEffect(() => {
    let alive = true;
    show(undefined);
    if (target) void call(request).then(view => { if (alive && view) show(view.contextText ?? ''); });
    return () => { alive = false; };
  }, [scope, target, chatId]);
  async function save(replace: boolean, clear = false) {
    if (busy || locked || !target || previous === undefined || (!clear && !text.trim())) return;
    if (replace && previous && !window.confirm(clear ? '¿Borrar el contexto de este destino?' : '¿Sustituir el contexto de este destino?')) return;
    setBusy(true);
    try {
      const result = await call({ ...request, text: clear ? '' : text, replace });
      const who = target === '*' ? 'todo el equipo' : agents.find(a => a.id === target)?.name;
      if (result) close('Contexto ' + (clear ? 'borrado' : 'guardado') + ' para ' + who + ' · ' + (scope === 'project' ? 'Proyecto' : chatId ? 'Este encargo' : 'Próximo encargo'));
    } finally { setBusy(false); }
  }
  return <section className="orq-team-msg" aria-label="Guardar contexto">
    <strong>Contexto del equipo</strong>
    <div className="orq-studio-actions">
      <select aria-label="Duración del contexto" disabled={busy} value={scope} onChange={e => choose(e.target.value === 'project' ? 'project' : 'run')}>
        <option value="run">{chatId ? 'Solo este encargo' : 'Solo el próximo encargo'}</option>
        <option value="project">Todo el proyecto</option>
      </select>
      <select aria-label="Destinatario del contexto" disabled={busy} value={target} onChange={e => select(e.target.value)}>
        <option value="">Elige destinatario</option><option value="*">Todo el equipo</option>
        {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    </div>
    <p>{scope === 'project' ? 'Se aplicará a los siguientes flujos y tandas de este proyecto.' :
      runLocked ?? 'Se aplicará solo a las siguientes tandas de este objetivo.'} Evita incluir secretos.</p>
    {previous && <details open><summary>Contexto guardado</summary><p>{previous}</p></details>}
    <textarea aria-label="Texto del contexto" value={text} maxLength={12000} placeholder="Convenciones, requisitos o referencias…" onChange={e => write(e.target.value)}/>
    <div className="orq-studio-actions">
      <button className="orq-btn" disabled={busy || locked || previous === undefined || !text.trim()} onClick={() => void save(false)}>{previous ? 'Añadir contexto' : 'Guardar contexto'}</button>
      {previous && <><button className="orq-btn" disabled={busy || locked || !text.trim()} onClick={() => void save(true)}>Sustituir</button>
        <button className="orq-btn" disabled={busy || locked} onClick={() => void save(true,true)}>Borrar</button></>}
      <button className="orq-btn" disabled={busy} onClick={() => close()}>Volver</button>
    </div>
  </section>;
}
