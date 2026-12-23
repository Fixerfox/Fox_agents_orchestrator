import { useState } from 'react';
import { Box, FileText, GitCompare, Image as Picture } from 'lucide-react';
import type { TeamChat } from '@orquestador/core';
import type { FilePreview, ProjectApi } from '@orquestador/editor';
import { PreviewBody, usePreview, useMedia } from '../runs';

interface Version {
  id: string;
  label: string;
  key: string;
  runId: string;
  path: string;
  mediaId?: string;
  uncertain?: boolean;
  missing?: boolean;
  live: boolean;
}

function filesOf(chat: TeamChat, names: Map<string, string>) {
  const groups = new Map<string, Map<string, Version>>();
  chat.rounds.forEach((round, i) => {
    const runId = round.runId;
    if (!runId) return;
    for (const e of round.media ?? []) {
      const key = [...(e.nodePath ?? []), e.nodeId].join('/');
      const title = e.type === 'file.produced' ? e.path : e.tool + ' · imagen ' + e.seq;
      const group = e.type === 'file.produced' ? 'file:' + title : 'media:' + runId + ':' + e.seq;
      const versions = groups.get(group) ?? new Map<string, Version>();
      const id = runId + ':' + key;
      versions.set(id, {
        id, runId, key, path: title, label: 'Tanda ' + (i + 1) + ' · ' + (names.get(e.nodeId) ?? e.nodeId) + ' · ' + e.nodeId,
        live: ['running', 'paused'].includes(round.status),
        ...(e.type === 'tool.media' ? { mediaId: e.mediaId, missing: !e.mediaId } : { uncertain: e.uncertain }),
      });
      groups.set(group, versions);
    }
  });
  return [...groups].map(([key, versions]) => ({ key, items: [...versions.values()] }));
}

function Body({ preview, strict, version }: { preview: FilePreview | { error: string } | undefined; strict: boolean; version: Version }) {
  const source = preview && !('error' in preview) ? preview.source : undefined;
  const fallback = source === 'live' || source === 'previous';
  const unavailable = strict && !!preview && !('error' in preview) &&
    (source !== 'run' || (!!preview.fromRunId && preview.fromRunId !== version.runId) || version.uncertain);
  return <>
    {version.uncertain && <p>Autoría sin confirmar.</p>}
    {fallback && <p>{source === 'live' ? 'Archivo actual del proyecto' : 'Copia de otra ejecución'}</p>}
    {unavailable ? <p>No hay una copia confirmada de este paso para comparar.</p> :
      <div className="tw-preview"><PreviewBody preview={preview}/></div>}
  </>;
}

function FileView({ api, version, strict }: { api: ProjectApi; version: Version; strict: boolean }) {
  const file = usePreview(api, version.mediaId || version.missing ? undefined : version.runId, version.key, version.path);
  const media = useMedia(api, version.runId, version.mediaId);
  return <article>
    <strong>{version.label}</strong>
    {version.missing ? <p>Imagen de herramienta no disponible.</p> :
      <Body preview={version.mediaId ? media : file} strict={strict} version={version}/>}
  </article>;
}

export function TeamFiles({ api, chat, names }: { api: ProjectApi; chat: TeamChat; names: Map<string,string> }) {
  const groups = filesOf(chat, names);
  const [picked, pick] = useState('');
  const [pair, setPair] = useState({ left: '', right: '' });
  const [compare, toggle] = useState(false);
  const group = groups.find(g => g.key === picked) ?? groups[0];
  if (!group) return <p className="tw-empty">Los archivos, imágenes y modelos aparecerán aquí cuando los agentes los generen.</p>;
  const versions = group.items;
  const right = versions.find(v => v.id === pair.right) ?? versions.at(-1)!;
  const other = versions.filter(v => v.id !== right.id);
  const left = other.find(v => v.id === pair.left) ?? other.at(-1);
  const comparing = compare && !!left;
  const view = (version: Version, side: 'left' | 'right') => <div key={side}>
    {versions.length > 1 && <select aria-label={side === 'left' ? 'Primera versión' : 'Versión seleccionada'} value={version.id}
      onChange={e => setPair({ ...pair, [side]: e.target.value })}>
      {(side === 'left' ? other : versions).map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
    </select>}
    <FileView key={version.id + version.path + version.live} version={version} api={api} strict={comparing}/>
  </div>;
  return <section className="tw-files">
    <div className="tw-file-list">{groups.map(g => {
      const v = g.items.at(-1)!;
      const Icon = v.mediaId || /\.(png|jpe?g|webp|gif)$/i.test(v.path) ? Picture : /\.(glb|gltf|obj|stl)$/i.test(v.path) ? Box : FileText;
      return <button key={g.key} aria-pressed={g.key === group.key} onClick={() => {
        pick(g.key); setPair({ left: '', right: '' }); toggle(false);
      }}><Icon size={16}/><span>{v.path}<small>{g.items.length > 1 ? g.items.length + ' versiones' : v.label}</small></span></button>;
    })}</div>
    <div className="tw-file-body">
      <header><strong>{right.path}</strong>
        {left && <button className="orq-btn orq-btn--small" aria-pressed={compare} onClick={() => toggle(!compare)}>
          <GitCompare size={15}/>{compare ? 'Ver una versión' : 'Comparar versiones'}</button>}</header>
      <div className="tw-panes" data-compare={comparing}>{comparing && view(left, 'left')}{view(right, 'right')}</div>
    </div>
  </section>;
}
