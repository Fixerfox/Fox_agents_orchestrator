import path from 'node:path';
import type { LibraryReader, RunRepository } from '@orquestador/core';
import type { ProjectStore } from './project';
import { MAX_INPUT_FILES } from './project-files';
import { findConflict, findPreview, snapshotStep } from './previews';
import { findMedia } from './media';
import { readRescued } from './rescued';
import { acceptRun, addFeedback, appendRunEvent, appendSupervisorCase, dismissInterruptedRun, listRuns, markCorrectedBy, markResumedBy, readRunDiagram, readRunLog, readRunSubdiagrams, startLoggedRun } from './run-log';

/** El proyecto como `RunRepository` [R56.5]. */
export function runRepositoryOf(store: ProjectStore): RunRepository {
  const dir = (runId: string) => store.paths.runDir(runId);
  return {
    maxInputFiles: MAX_INPUT_FILES,
    start: (orchestrator, diagram, order, options, copies) => startLoggedRun(orchestrator, store, diagram, order, options, copies),
    list: (opts) => listRuns(store.paths.runsDir, opts),
    readEvents: async (runId) => (await readRunLog(dir(runId))).events,
    readDiagram: (runId) => readRunDiagram(dir(runId)),
    readSubdiagrams: (runId) => readRunSubdiagrams(dir(runId)),
    readRescued: (runId) => readRescued(dir(runId)),
    markResumedBy: (runId, by) => markResumedBy(dir(runId), by),
    markCorrectedBy: (runId, by) => markCorrectedBy(dir(runId), by),
    dismissInterrupted: (runId) => dismissInterruptedRun(dir(runId)),
    acceptRun: (runId, acceptance) => acceptRun(dir(runId), acceptance),
    addFeedback: (runId, body) => addFeedback(dir(runId), body),
    appendEvent: (runId, body) => appendRunEvent(dir(runId), body),
    addSupervisorCase: (c) => appendSupervisorCase(store.paths.supervisorCasesFile, c),
    snapshotStep: ({ runId, ...args }) => snapshotStep({ runDir: dir(runId), ...args }),
    findPreview: (runId, key, rel) => findPreview(dir(runId), key, rel),
    findConflict: (runId, rel) => findConflict(dir(runId), rel),
    findMedia: (runId, mediaId) => findMedia(dir(runId), mediaId),
    outputFolder: (runId) => path.join(dir(runId), 'output'),
    workRoot: () => store.getWorkFolder(),
    inputFiles: (rels) => store.inputFiles(rels),
    attachmentInputPath: (id) => store.attachmentInputPath(id),
  };
}

/** El proyecto como `LibraryReader`: siempre lo que hay en disco [R56.5]. */
export function libraryReaderOf(store: ProjectStore): LibraryReader {
  return {
    agents: () => store.runtimeAgents(),
    privateSource: (id, instructions) => {
      const source = store.agentContexts.get(id);
      if (!source || store.baseContext) return;
      if (instructions === source || instructions.startsWith(source + '\n\n')) return source;
    },
    contexts: () => store.listContexts(),
    skills: () => store.listSkills(),
    mcp: () => store.listMcp(),
    diagram: (id) => store.diagrams.load(id),
    diagramIds: () => store.diagrams.list(),
    recollections: async () => {
      const index = await store.recall();
      return index.enabled ? index.items : [];
    },
    projectMemory: () => store.loadProjectMemory(),
  };
}
