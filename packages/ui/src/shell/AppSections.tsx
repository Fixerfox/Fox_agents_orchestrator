import { useState } from 'react';
import { projectPermission, type ProjectPermission } from '@orquestador/core';
import { t } from '@orquestador/editor';
import { AssistantPanel } from '../assistant';
import { downloadText } from '../common';
import { DesignerScreen, DiagramsScreen } from '../diagrams';
import { AgentQuickEditor, LibraryScreen } from '../knowledge';
import { JobsScreen, RunsScreen } from '../runs';
import { ProjectScreen, SettingsDialog } from '../settings';
import { VersionsScreen } from '../versions';
import type { AppModel } from './useApp';

/** El asistente, en el lateral del Diseñador o en el panel acoplado [R29.5][R38.1]. */
export function AppAssistant({ app }: { app: AppModel }) {
  return <AssistantPanel api={app.api} host={app.assistantHost} tabs={app.assistant.tabs} setTabs={app.assistant.setTabs} confirmActions={projectPermission(app.config.settings ?? {}) !== 'full'} where={app.section} onClose={() => app.layout.setAssistOpen(false)} />;
}

function Designer({ app }: { app: AppModel }) {
  const { layout, sel, config: conf } = app;
  return (
    <DesignerScreen
      launchReminder={app.launcher.pending && (
        <div className="orq-launch-reminder">
          <div>
            <strong>{app.launcher.pending.problem.location}</strong>
            <span>{app.launcher.pending.problem.message}</span>
          </div>
          <button type="button" className="orq-btn orq-btn--small orq-launch-back" disabled={app.launcher.checking} onClick={() => void app.launcher.resume()}>
            {t('rundlg.back')}
          </button>
          <button type="button" className="orq-icon-btn" disabled={app.launcher.checking} aria-label={t('rundlg.discard')} title={t('rundlg.discard')} onClick={app.launcher.discardRepair}>×</button>
        </div>
      )}
      api={app.api}
      session={app.session}
      snap={app.snap}
      doc={app.doc}
      sel={sel}
      lib={app.lib}
      designer={app.designer}
      leftOpen={layout.leftOpen}
      sideWidth={layout.sideWidth}
      onSideWidth={layout.setSideWidth}
      sideVisible={layout.sideVisible}
      diagramPanel={layout.diagramPanel}
      onDiagramSettings={() => layout.toggleDiagramPanel(() => sel.select(''))}
      onCloseDiagramPanel={() => layout.setDiagramPanel(false)}
      assistant={layout.assistOpen ? <AppAssistant app={app} /> : undefined}
      events={app.run.events}
      runningIds={app.runningIds}
      askingIds={app.askingIds}
      files={conf.settings ? { engine: conf.engine, defaultModel: conf.settings.defaultModel, folder: conf.workFolder, permissions: projectPermission(conf.settings), onPermissions: (level: ProjectPermission) => void conf.setPermissions(level) } : undefined}
      fail={app.fail}
      guard={app.guard}
      openLibrary={app.openLibrary}
      agentEditor={(p) => <AgentQuickEditor api={app.api} drafts={app.drafts} assistantReady={conf.engine !== 'simulated'} {...p} />}
    />
  );
}

/** La pantalla de la sección abierta [R32.13]. */
export function AppSections({ app }: { app: AppModel }) {
  const { api, section, setSection, snap, doc, designer, run, client, runsIndex, layout, goRuns, launcher } = app;
  // Solo durante esta apertura, aunque dos proyectos compartan nombre [R225.3].
  const [search, setSearch] = useState<{ project: AppModel['opened']; text: string }>();
  const openInDesigner = (id: string) => {
    setSection('diagrams');
    if (id !== snap.diagram.id) void doc.openDiagram(id);
  };
  return (
    <div className="orq-shell__content" data-testid="content">
      {section === 'diagrams' && <Designer app={app} />}
      {section === 'runs' && (
        <RunsScreen
          api={api}
          main={run}
          index={runsIndex}
          nav={app.runsNav}
          onNav={app.setRunsNav}
          onJobs={() => setSection('jobs')}
          subOpen={layout.runsSub}
          onToggleSub={() => layout.setRunsSub((v) => !v)}
          onControlMain={(a) => void client.control(a)}
          onAnswerMain={(q, text) => void client.answer(q, text)}
          agentNames={designer.agentNames}
          onExport={(id, jsonl) => downloadText(`${id}.jsonl`, jsonl)}
          onAskAssistant={(text, title) => app.askAssistant(text, false, title)}
        />
      )}
      {(section === 'agents' || section === 'knowledge') && (
        <LibraryScreen
          api={api}
          section={section}
          open={app.libOpen}
          drafts={app.drafts}
          onGo={app.openLibrary}
          onChanged={() => void app.lib.reloadAgents()}
          onAskClaude={(text, title) => app.askAssistant(text, false, title)}
          version={app.libVersion}
          assistantReady={app.config.engine !== 'simulated'}
          onOpenTerminal={() => void app.terminals.openTerminal('claude').catch(() => undefined)}
        />
      )}
      {section === 'project' && (
        <ProjectScreen
          api={api}
          live={run.live}
          startWizard={app.wizard}
          onWizardShown={() => app.setWizard(false)}
          onChanged={() => void app.lib.reloadAgents()}
          onGoDiagrams={app.goDiagrams}
          onOpenSettings={() => setSection('settings')}
          onOpenRun={(runId) => app.goRuns({ section: 'history', runId })}
        />
      )}
      {section === 'versions' && <VersionsScreen api={api} version={app.libVersion + app.runningIds.length} onOpenRun={(runId) => app.goRuns({ section: 'history', runId })} />}
      {section === 'settings' && <SettingsDialog api={api} onSaved={app.config.setSettings} />}
      {section === 'jobs' && (
        <JobsScreen
          api={api}
          index={runsIndex}
          version={doc.diagramList}
          onLaunch={(id) => void launcher.openLaunch(id)}
          search={search && search.project === app.opened ? search.text : ''}
          onSearch={(text) => setSearch({ project: app.opened, text })}
          onEdit={openInDesigner}
          onNew={app.goDiagrams}
          onOpenRuns={goRuns}
        />
      )}
      {section === 'library' && (
        <DiagramsScreen
          api={api}
          diagrams={doc.diagramList}
          currentId={snap.diagram.id}
          runningIds={app.runningIds}
          askingIds={app.askingIds}
          onOpen={openInDesigner}
          onNew={() => void doc.newDiagram().then(app.goDiagrams)}
          menu={(id) => designer.diagramMenu(id).map((m) => (m.id === 'd-open' ? { ...m, disabled: false, onSelect: () => openInDesigner(id) } : m))}
        />
      )}
    </div>
  );
}
