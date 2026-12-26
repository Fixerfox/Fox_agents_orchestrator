import { useEffect, useRef, useState } from 'react';
import { t, type EditorSession, type ProjectApi, type ProjectInfo } from '@orquestador/editor';
import type { DeliverableSpec, Diagram, Engine, UnansweredPolicy } from '@orquestador/core';
import type { BranchPick } from './BranchField';
import type { InputItem } from './RunDialog';
import type { LaunchProblem } from './launchProblems';

export interface LaunchDraft {
  input: string;
  limit: string;
  files: InputItem[];
  engine: Engine;
  stay: boolean;
  whenBusy: 'parallel' | 'queue';
  watched: boolean;
  unanswered: UnansweredPolicy;
  deliverable?: DeliverableSpec | null;
  git?: { pick: BranchPick; branch: string | undefined };
}

export interface RepairOptions {
  api: ProjectApi;
  session: EditorSession;
  opened: ProjectInfo | undefined;
  save: () => Promise<void>;
  fail: (message: string) => void;
  confirm: (message: string) => boolean;
  openProblem: (nodeId?: string) => void;
  sharedFans: boolean;
}

interface Repair {
  id: string;
  name: string;
  problem: LaunchProblem;
  draft: LaunchDraft;
}

type Dialog = { diagram: Diagram; repair?: Repair; missing?: InputItem[] };

/** Un borrador en memoria por apertura de proyecto. El nombre del proyecto puede repetirse [R222.3]. */
export function useLaunchRepair({ api, session, opened, save, fail, confirm, openProblem, sharedFans }: RepairOptions) {
  const [dialog, setDialog] = useState<Dialog>();
  const [pending, setPending] = useState<Repair>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string>();
  const active = useRef(opened);
  const current = () => opened && active.current === opened;
  useEffect(() => {
    active.current = opened;
    setDialog(undefined);
    setPending(undefined);
    setChecking(false);
    setError(undefined);
    return () => { active.current = undefined; };
  }, [opened]);
  const checkTarget = async () => {
    const res = await api.currentProject().catch(() => undefined);
    if (!current()) return false;
    const info = res?.ok ? res.value : undefined;
    if (!info || opened?.global || info.global || info.name !== opened?.name || (opened?.folder && info.folder !== opened.folder)) {
      fail(t('rundlg.noTarget'));
      return false;
    }
    return true;
  };
  const saveChanges = async () => {
    if (session.getSnapshot().dirty) await save();
    return !!current() && !session.getSnapshot().dirty;
  };
  const visit = async (problem: LaunchProblem, draft: LaunchDraft) => {
    if (!dialog || checking || !current()) return;
    const { diagram } = dialog;
    const change = session.diagram.id !== problem.diagramId;
    if (change && session.getSnapshot().dirty && !confirm(t('rundlg.saveBefore', { name: session.diagram.name }))) return;
    setChecking(true);
    setError(undefined);
    try {
      if (!(await checkTarget())) return setError(t('rundlg.noTarget'));
      if (change) {
        if (session.getSnapshot().readOnly) return setError(t('error.locked'));
        const target = await api.loadDiagram(problem.diagramId);
        if (!current()) return;
        if (!target.ok) return setError(t('rundlg.noDiagram', { name: problem.location }));
        if (!(await saveChanges())) return setError(t('rundlg.saveFailed'));
        session.load(target.value);
      }
      session.goTo(problem.path);
      const level = session.getSnapshot().level;
      const node = level.nodes.find(n => n.id === problem.nodeId);
      setPending({ id: diagram.id, name: diagram.name, draft, problem });
      setDialog(undefined);
      openProblem(node?.id);
    } catch {
      if (current()) setError(t('rundlg.failed'));
    } finally {
      if (current()) setChecking(false);
    }
  };
  const resume = async () => {
    if (!pending || checking || !current()) return;
    setChecking(true);
    try {
      if (!(await checkTarget()) || !(await saveChanges())) return;
      const result = await api.loadDiagram(pending.id);
      if (!current()) return;
      if (!result.ok) return fail(t('rundlg.noDiagram', { name: pending.name }));
      const { files } = pending.draft;
      let missing: InputItem[] = [];
      if (files.length > 0) {
        const checked = await api.checkRunInputs({
          attachments: files.flatMap(f => f.kind === 'attachment' ? [f.id] : []),
          files: files.flatMap(f => f.kind === 'project' ? [f.path] : []),
        });
        if (!current()) return;
        if (!checked.ok) return fail(t('rundlg.inputsFailed'));
        missing = files.filter(f => f.kind === 'attachment' ? checked.value.attachments.includes(f.id) : checked.value.files.includes(f.path));
      }
      setDialog({ diagram: result.value, repair: pending, missing });
      setPending(undefined);
    } catch {
      if (current()) fail(t('rundlg.inputsFailed'));
    } finally {
      if (current()) setChecking(false);
    }
  };
  const closeLaunch = () => {
    setError(undefined);
    setDialog(undefined);
  };
  return {
    dialog: current() ? dialog : undefined, pending: current() ? pending : undefined,
    setDialog, closeLaunch, checking, error, visit, resume, sharedFans, current, checkTarget,
    discardRepair: () => setPending(undefined),
  };
}
