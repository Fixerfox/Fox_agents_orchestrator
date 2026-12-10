import type { ObservationDoc } from '../execution';

/** Un documento del Observador y dónde está, relativo al proyecto. */
export interface StoredObservations {
  doc: ObservationDoc;
  /** Ruta del `.md`. */
  file: string;
}

/** Dónde se guarda lo que apunta el Observador [R105.12]. */
export interface ObservationRepository {
  /** El de una ejecución, si se observó. */
  load(runId: string): Promise<StoredObservations | undefined>;
  /** Los del proyecto, del más nuevo al más antiguo. */
  list(): Promise<StoredObservations[]>;
  /** Escribe el `.json` y el `.md`, de forma atómica. */
  save(doc: ObservationDoc): Promise<StoredObservations>;
  /** Texto de un archivo citado como prueba: del proyecto o de la carpeta del código. `undefined` si no está en ellas [R105.10]. */
  readEvidence(file: string, codeFolder?: string): Promise<string | undefined>;
  /** Carpeta absoluta de una ejecución. */
  runDir(runId: string): string;
}
