import { createContext, useContext } from 'react';
import { Boxes, Folder } from 'lucide-react';
import type { ProjectInfo } from '@orquestador/editor';

/** Estos datos son etiquetas del proyecto activo, no rutas ni identificadores [R126.1]. */
export const ActiveProject = createContext<ProjectInfo | undefined>(undefined);

export function ProjectLocation({ launch = false }: { launch?: boolean }) {
  const project = useContext(ActiveProject);
  if (!project) return null;
  return <div className="orq-project-location">
    {project.global ? <><Boxes size={16}/>Biblioteca global · Abre un proyecto para ejecutar.</> : <>
      <Folder size={16}/>{launch ? 'Se ejecutará en' : 'Proyecto'} <strong>{project.name}</strong>
      {project.folder && <span>{project.folder}</span>}
    </>}
  </div>;
}
