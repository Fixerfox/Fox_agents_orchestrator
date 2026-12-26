# SPEC-227 · Historial de conversaciones por proyecto

**Estado** Implementada · **Hito** M25 · **Prioridad** P2, media

## Problema y recorrido

En una lista de treinta conversaciones con títulos repetidos cuesta distinguir un trabajo que espera respuesta de un hilo con texto sin enviar. Al abrir Conversaciones, la persona identifica el proyecto, busca por título y vuelve al borrador concreto. El historial conserva las restricciones de la sesión en curso y la protección de SPEC-221.

## Requisitos

**R227.1** [M25] Identificar el proyecto en el panel y buscar en los títulos de sus conversaciones sin distinguir mayúsculas ni tildes. Conservar la fecha, la marca de conversación actual y el identificador técnico en el detalle. Distinguir carga, error, historial vacío y búsqueda sin resultados.

**R227.2** [M25] Agrupar en Pendientes, Borradores y Recientes manteniendo el orden de actualización dentro de cada grupo. Cada conversación aparece una sola vez. Las preguntas del agente y del coordinador, aprobaciones, pausas y bloqueos tienen prioridad. Si una conversación pendiente tiene borrador, mostrar también su marca. El estado actual prevalece sobre el resumen guardado.

**R227.3** [M25] Indicar los borradores del editor principal en esta ventana y este proyecto, incluido Nuevo chat antes del primer envío. Nunca mostrar el texto del borrador en la lista, guardarlo en disco ni enviarlo en la búsqueda. Volver a cada hilo conserva el texto y la selección conforme a SPEC-221. Un trabajo activo impide cambiar de hilo pero permite consultar y buscar.

## Implementación y verificación

[TeamPanel](../packages/ui/src/shell/TeamPanel.tsx) combina el índice del proyecto con el estado del chat abierto. [chatDrafts](../packages/ui/src/shell/chatDrafts.ts) permite consultar la presencia de texto en cada hilo sin incluir su contenido en el historial. El filtro actúa en la ventana sobre el título disponible, que resume los primeros 80 caracteres. Las secciones vacías se ocultan.

[Pruebas del historial](../packages/ui/test/chat-explorers.test.tsx) y [de protección de borradores](../packages/ui/test/chat-drafts.test.tsx) con treinta sesiones, títulos repetidos, consultas con tildes y dos proyectos que comparten identificadores de hilo. Se cubren cambios de propósito del editor, carga fallida y un agente con pregunta pendiente mientras su conversación sigue en ejecución. La navegación no envía mensajes ni aprueba planes.
