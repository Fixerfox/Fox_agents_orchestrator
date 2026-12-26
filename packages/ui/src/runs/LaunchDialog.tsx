import { useEffect, useState } from 'react';
import { finalSteps, type Diagram, type UnansweredPolicy } from '@orquestador/core';
import { t, type ProjectApi } from '@orquestador/editor';
import { launchProblems, type LaunchProblem } from './launchProblems';
import { RunDialog } from './RunDialog';
import type { RunLauncher } from './useRunLauncher';
import type { RunsIndex } from './useRunsIndex';

interface Props {
  api: ProjectApi;
  launcher: RunLauncher;
  runsIndex: RunsIndex;
  engine: 'simulated' | 'claude' | 'codex';
  currentDiagramId: string;
  defaultMaxTokens: number | undefined;
  /** La política de Ajustes para preguntas sin respuesta [R70.19]. */
  defaultUnanswered?: UnansweredPolicy | undefined;
  /** Modo desarrollador activo [R105.2]. */
  developerMode?: boolean | undefined;
  onEngine: (engine: 'simulated' | 'claude' | 'codex') => void;
}

/** Diálogo de lanzar el diagrama elegido [R52.7]. */
export function LaunchDialog({ api, launcher, runsIndex, engine, currentDiagramId, defaultMaxTokens, defaultUnanswered, developerMode, onEngine }: Props) {
  const { launch, lastInput, lastInputs, maxTokens } = launcher;
  const { sharedFans } = launcher;
  const [checked, setChecked] = useState<{ diagram: Diagram; issues: LaunchProblem[]; failed?: boolean }>();
  useEffect(() => {
    if (!launch) {
      setChecked(undefined);
      return;
    }
    let active = true;
    void launchProblems(launch, api, sharedFans).then(issues => {
      if (active) setChecked({ diagram: launch, issues });
    }).catch(() => {
      if (active) setChecked({ diagram: launch, issues: [], failed: true });
    });
    return () => { active = false; };
  }, [launch, api, sharedFans]);
  if (!launch) return null;
  const issues = checked?.diagram === launch ? checked.issues : undefined;
  return (
    <RunDialog
      key={launch.id}
      diagramName={launch.name}
      diagramId={launch.id}
      engine={engine}
      runnable={issues !== undefined && !checked?.failed && !issues.some(p => p.severity === 'error')}
      review={{
        issues, checking: launcher.checking || !issues, error: checked?.failed ? t('rundlg.failed') : launcher.error, visit: launcher.visit,
        draft: launcher.dialog?.repair?.draft, missing: launcher.dialog?.missing ?? [],
      }}
      lastInput={lastInputs.current.get(launch.id) ?? (launch.id === currentDiagramId ? lastInput : '')}
      defaultLimit={maxTokens ?? defaultMaxTokens}
      unanswered={launcher.lastUnanswered.current.get(launch.id) ?? defaultUnanswered}
      onEngine={onEngine}
      onStart={() => undefined}
      onLaunch={(o, l, d, f, opts) => void launcher.onLaunch(launch, o, l, d, f, opts)}
      busyRuns={{ running: runsIndex.runs.filter((r) => r.status === 'running' && r.diagramId === launch.id).length, queued: runsIndex.queue.filter((q) => q.diagramId === launch.id).length }}
      api={api}
      developerMode={developerMode}
      onClose={launcher.closeLaunch}
      deliverable={launch.deliverable}
      finals={finalSteps(launch).map((id) => launch.nodes.find((n) => n.id === id)?.label ?? id)}
      onSaveDeliverable={(spec) => launcher.saveDeliverableTo(launch, spec)}
    />
  );
}
