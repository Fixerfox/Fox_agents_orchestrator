import { useEffect, useId, useRef } from 'react';
import { Bot, BookOpen, CircleAlert, CircleDashed, CircleHelp, Clock3, FolderGit2, FolderTree, GitBranch, House, MessageSquare, Pause, Rocket, Settings, ShieldCheck, Unplug, Waypoints } from 'lucide-react';
import { t, type MessageKey } from '@orquestador/editor';
import { HandMark } from '../common';
import type { ChatNotice } from './chatNotice';

const noticeIcons = { working: CircleDashed, approval: ShieldCheck, paused: Pause, question: CircleHelp, blocked: CircleAlert, unknown: Unplug };

export type SectionId = 'project' | 'diagrams' | 'library' | 'agents' | 'knowledge' | 'jobs' | 'runs' | 'versions' | 'settings';

const ITEMS: { id: SectionId; icon: typeof Bot; label: MessageKey; full?: MessageKey }[] = [
  // Orden pedido por el usuario (05/11): lo que se usa al trabajar arriba, el proyecto al final.
  { id: 'runs', icon: Clock3, label: 'nav.runs', full: 'nav.runs.full' },
  { id: 'jobs', icon: Rocket, label: 'nav.jobs' },
  { id: 'diagrams', icon: Waypoints, label: 'nav.diagrams' },
  { id: 'library', icon: FolderTree, label: 'nav.library' },
  { id: 'agents', icon: Bot, label: 'nav.agents' },
  { id: 'knowledge', icon: BookOpen, label: 'nav.knowledge', full: 'nav.knowledge.full' },
  { id: 'versions', icon: GitBranch, label: 'nav.versions', full: 'nav.versions.full' },
  { id: 'project', icon: FolderGit2, label: 'nav.project' },
];

interface Props {
  section: SectionId;
  onGo: (s: SectionId) => void;
  onHome: () => void;
  onChat: () => void;
  chatOpen?: boolean;
  notice?: ChatNotice;
  /** Marca de atención (preguntas pendientes) en Ejecuciones [R32.18]. */
  runsBadge?: number;
  /** El diagrama abierto tiene un agente esperando respuesta [R39.6]. */
  designerAsking?: boolean;
}

/** Rail global con icono y texto: secciones de la aplicación a pantalla completa [R32.13]. */
export function NavRail({ section, onGo, onHome, onChat, chatOpen, notice, runsBadge = 0, designerAsking = false }: Props) {
  const chatButton = useRef<HTMLButtonElement>(null);
  const openedFromRail = useRef(false);
  const statusId = useId();
  const NoticeIcon = notice && notice.state !== 'idle' ? noticeIcons[notice.state] : null;
  useEffect(() => {
    if (!chatOpen && openedFromRail.current) {
      openedFromRail.current = false;
      chatButton.current?.focus();
    }
  }, [chatOpen]);
  const item = (id: SectionId, Icon: typeof Bot, label: MessageKey, full?: MessageKey) => {
    const name = t(full ?? label);
    return (
      <button
        key={id}
        type="button"
        className={`orq-nav__item${section === id ? ' is-on' : ''}`}
        aria-label={id === 'runs' && runsBadge > 0 ? `${name} (${runsBadge})` : name}
        aria-current={section === id ? 'page' : undefined}
        title={name}
        onClick={() => onGo(id)}
      >
        <Icon size={20} strokeWidth={1.6} aria-hidden="true" />
        <span aria-hidden="true">{t(label)}</span>
        {id === 'diagrams' && designerAsking && <HandMark size={12} />}
        {id === 'runs' && runsBadge > 0 && (
          <em className="orq-nav__badge" aria-hidden="true">
            {runsBadge}
          </em>
        )}
      </button>
    );
  };
  return (
    <nav className="orq-nav" aria-label={t('nav.title')}>
      <button type="button" className="orq-nav__item" aria-label="Inicio" title="Inicio y proyectos" onClick={onHome}>
        <House size={20} strokeWidth={1.6} aria-hidden="true" />Inicio
      </button>
      <button ref={chatButton} type="button" className="orq-nav__item orq-nav__chat" aria-label="Chat" aria-haspopup="dialog"
        aria-describedby={statusId} title={notice?.label ? 'Chat · ' + notice.label : 'Chat del orquestador'}
        onClick={() => { openedFromRail.current = true; onChat(); }}>
        <MessageSquare size={20} strokeWidth={1.6} aria-hidden="true"/>Chat
        {NoticeIcon && <span className="orq-nav__notice" data-attention={!!notice?.attention} aria-hidden="true">
          <NoticeIcon size={13} strokeWidth={2.25}/>{notice?.count && notice.count > 1 ? notice.count : null}
        </span>}
      </button>
      <span className="orq-sr" id={statusId} aria-live={chatOpen ? 'off' : 'polite'} aria-atomic="true">
        {notice?.label ? 'Chat · ' + notice.label : ''}
      </span>
      {ITEMS.map((i) => item(i.id, i.icon, i.label, i.full))}
      <span className="orq-nav__gap" />
      {item('settings', Settings, 'nav.settings')}
    </nav>
  );
}
