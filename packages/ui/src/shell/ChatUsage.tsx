import type { TeamChat } from '@orquestador/core';

type TeamUsage = NonNullable<TeamChat['usage']>;

const roles = { planner: 'Coordinación', agents: 'Agentes', supervisor: 'Supervisión', other: 'Otras consultas' };
const format = (n: number) => n.toLocaleString('es');

/** La caché forma parte de la entrada. No deducir una tarifa ni completar datos ausentes. */
export function ChatUsage({ usage, tokens }: { usage: TeamUsage; tokens: number }) {
  const rows = (Object.keys(roles) as (keyof TeamUsage)[]).flatMap(role => {
    const data = usage[role];
    return data ? [{ ...data, role }] : [];
  });
  const cached = rows.reduce((sum, r) => sum + r.cachedTokens, 0);
  const measured = rows.reduce((sum, r) => sum + r.inputTokens + r.outputTokens, 0);
  return <section className="orq-chat-usage" aria-label="Consumo del encargo">
    <strong>{format(tokens)} tokens</strong>
    <p><span>{format(measured - cached)} nuevos</span> · <span>{format(cached)} de caché</span>
      {measured < tokens && <> · <span>{format(tokens - measured)} sin desglose</span></>}</p>
    <dl>{rows.map(r => <div key={r.role}>
      <dt>{roles[r.role]} <b>{format(r.inputTokens + r.outputTokens)}</b></dt>
      <dd>Entrada <b>{format(r.inputTokens)}</b></dd>
      <dd>De ella, leídos de caché <b>{format(r.cachedTokens)}</b></dd>
      <dd>Salida <b>{format(r.outputTokens)}</b></dd>
    </div>)}</dl>
    <small>El presupuesto suma la entrada completa y la salida. Los tokens nuevos incluyen la entrada sin caché y la salida.</small>
  </section>;
}
