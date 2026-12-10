import { CircleAlert, LogIn, MessageCircleQuestion, ShieldAlert } from 'lucide-react';
import { t, type LiveNodeStatus, type MessageKey, type SubdiagramProgress } from '@orquestador/editor';

const MAX_ACTIVE = 2;

/** Lo justo del avance para la tarjeta: así solo se redibuja cuando cambia algo que se ve [R104.5][R104.15]. */
export interface InsideView {
  done: number;
  total: number;
  active: { key: string; label: string; status: LiveNodeStatus; round?: string }[];
  more: number;
  /** Primer paso que pregunta, que falló y con avisos, a cualquier profundidad [R104.6]. */
  waiting?: string;
  failed?: string;
  alert?: string;
  alerts: number;
  reused?: true;
}

export function insideView(p: SubdiagramProgress): InsideView {
  return {
    done: p.done,
    total: p.total,
    active: p.active.slice(0, MAX_ACTIVE).map((a) => ({ key: a.key, label: a.label, status: a.status, ...(a.loop ? { round: t('node.loop.round', { n: a.loop.n, max: a.loop.max }) } : {}) })),
    more: Math.max(0, p.active.length - MAX_ACTIVE),
    ...(p.waiting[0] ? { waiting: p.waiting[0] } : {}),
    ...(p.failed[0] ? { failed: p.failed[0] } : {}),
    ...(p.alerts[0] ? { alert: p.alerts[0] } : {}),
    alerts: p.alerts.length,
    ...(p.reused ? { reused: true as const } : {}),
  };
}

/** Lo mismo en una frase, para quien no ve la tarjeta [R104.14]. */
export function insideAria(v: InsideView): string {
  return [
    v.reused ? t('inside.reused') : t('inside.done', { done: v.done, total: v.total }),
    ...v.active.map((a) => `${a.label}: ${t(`node.status.${a.status}` as MessageKey)}`),
    v.more > 0 ? t('inside.more', { n: v.more }) : '',
    v.waiting ? t('inside.waiting') : '',
    v.failed ? t('inside.failed') : '',
    v.alerts > 0 ? t('inside.alerts', { n: v.alerts }) : '',
  ]
    .filter(Boolean)
    .join(', ');
}

function Mark({ icon: Icon, text, tone, onClick }: { icon: typeof LogIn; text: string; tone: string; onClick?: (() => void) | undefined }) {
  return (
    <button
      type="button"
      className={`orq-inside__mark is-${tone} nodrag nopan`}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
    >
      <Icon size={12} aria-hidden="true" />
      {text}
    </button>
  );
}

/** Resumen de un subdiagrama en su tarjeta: avance, pasos activos, lo que te necesita y cómo entrar [R104.5–R104.7]. */
export function NodeInside({ view: v, onGoTo, onEnter }: { view?: InsideView | undefined; onGoTo?: ((key: string) => void) | undefined; onEnter?: (() => void) | undefined }) {
  const go = (key: string | undefined) => (key && onGoTo ? () => onGoTo(key) : undefined);
  return (
    <span className="orq-inside">
      {v?.reused ? (
        <span className="orq-inside__count">{t('inside.reused')}</span>
      ) : v ? (
        <>
          {v.active.length > 0 && (
            <span className="orq-inside__bar" aria-hidden="true">
              <i style={{ width: `${Math.round((v.done / v.total) * 100)}%` }} />
            </span>
          )}
          {v.active.map((a) => (
            <span key={a.key} className={`orq-inside__step is-${a.status}`}>
              <i aria-hidden="true" />
              <span>{a.round ? `${a.label} · ${a.round}` : a.label}</span>
            </span>
          ))}
          {v.more > 0 && <span className="orq-inside__more">{t('inside.more', { n: v.more })}</span>}
        </>
      ) : null}
      <span className="orq-inside__marks">
        {v?.waiting && <Mark icon={MessageCircleQuestion} tone="ask" text={t('inside.waiting')} onClick={go(v.waiting)} />}
        {v?.failed && <Mark icon={CircleAlert} tone="bad" text={t('inside.failed')} onClick={go(v.failed)} />}
        {v && v.alerts > 0 && <Mark icon={ShieldAlert} tone="warn" text={v.alerts === 1 ? t('node.alerts.one') : t('node.alerts', { n: v.alerts })} onClick={go(v.alert)} />}
        {onEnter && <Mark icon={LogIn} tone="enter" text={t('inside.enter')} onClick={onEnter} />}
      </span>
    </span>
  );
}
