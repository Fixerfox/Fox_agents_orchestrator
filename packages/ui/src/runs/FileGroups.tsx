import { useMemo, useState, type ReactNode } from 'react';
import { ArrowUpRight, Folder, Users } from 'lucide-react';
import { t, type RunFile } from '@orquestador/editor';
import './file-explorer.css';

type Grouping = 'all' | 'folder' | 'agent';
type Owner = { key: string; label: string };
function fileOwners(file: RunFile) {
  const owners = new Map<string, Owner>();
  const unknown = { key: 'unknown', label: t('fview.unknown') };
  if (!file.steps.length) return [unknown];
  for (const step of file.steps) {
    if (step.uncertain) owners.set('uncertain', { key: 'uncertain', label: t('fview.uncertain') });
    else if (!step.agents.length) owners.set(unknown.key, unknown);
    for (const agent of step.agents) {
      const key = 'agent:' + agent.id;
      owners.set(key, { key, label: agent.name });
    }
  }
  return owners.values();
}

function folderOf(path: string) {
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return slash < 0 ? '' : path.slice(0, slash);
}

export function fileGroups(files: readonly RunFile[], by: Grouping) {
  if (by === 'all') return [{ key: 'all', label: '', items: files }];
  const groups = new Map<string, { key: string; label: string; items: RunFile[] }>();
  for (const f of files) {
    const folder = folderOf(f.path);
    const parents = by === 'agent' ? fileOwners(f) : [{ key: 'folder:' + folder, label: folder || t('fview.root') }];
    for (const group of parents) {
      if (!groups.has(group.key)) groups.set(group.key, { ...group, items: [] });
      groups.get(group.key)!.items.push(f);
    }
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label, 'es'));
}

interface Props {
  files: readonly RunFile[];
  children: (file: RunFile) => ReactNode;
}

export function FileGroups({ files, children }: Props) {
  const [by, group] = useState<Grouping>('all');
  const groups = useMemo(() => fileGroups(files, by), [files, by]);
  const Icon = by === 'folder' ? Folder : Users;
  return <>
    <label className="orq-fgroup__picker">{t('fview.group')}
      <select value={by} onChange={e => group(e.target.value as Grouping)}>
        <option value="all">{t('fview.all')}</option>
        <option value="folder">{t('fview.folder')}</option>
        <option value="agent">{t('fview.agent')}</option>
      </select>
    </label>
    {groups.map(g => by === 'all' ? <ul key={g.key}>{g.items.map(children)}</ul> :
      <details className="orq-fgroup" key={g.key} open>
        <summary><Icon size={14} aria-hidden="true"/>{g.label} <small>{g.items.length}</small></summary>
        <ul>{g.items.map(children)}</ul>
      </details>)}
  </>;
}

/** Enlaces a los pasos documentados. No atribuyen líneas de una diferencia global a un solo paso. */
export function FileSteps({ file, labelOf, onStep }: {
  file: RunFile;
  labelOf: (id: string, path: readonly string[]) => string;
  onStep: (key: string) => void;
}) {
  if (!file.steps.length) return null;
  return <div className="orq-file-steps" role="group" aria-label={t('fview.related')}>
    <span className="orq-hint">{t(file.uncertain ? 'fview.uncertain' : 'fview.steps')}</span>
    {file.steps.map(s => {
      const name = labelOf(s.nodeId, s.nodePath) + (s.uncertain && !file.uncertain ? ' · ' + t('fview.uncertain') : '');
      return <button type="button" className="orq-btn orq-btn--small" key={s.key} title={s.key}
        aria-label={t('fview.jump', { name, key: s.key })} onClick={() => onStep(s.key)}>
        <ArrowUpRight size={14} aria-hidden="true"/>
        {name}{s.nodePath.length ? ' · ' + s.nodePath.join('/') : ''}
      </button>;
    })}
  </div>;
}
