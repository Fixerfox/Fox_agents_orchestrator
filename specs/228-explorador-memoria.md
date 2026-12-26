# SPEC-228 · Explorador de memoria con procedencia y uso

**Estado** Implementada · **Hito** M25 · **Prioridad** P2, media

## Problema y recorrido

La memoria reúne recursos, preferencias y resultados. Saber que existe un recuerdo no explica si sigue vigente o si intervino en el encargo. Desde el chat se debe poder aislar la versión actual, entender por qué otra quedó fuera y consultar su procedencia sin copiar identificadores.

## Requisitos

**R228.1** [M25] Combinar la búsqueda existente con los filtros Todos, Vigentes, Sustituidos y Excluidos. Mostrar estado y motivo en texto, fecha, versión disponible, agente o ámbito y las reservas registradas. Una sustitución conserva su motivo. La pausa global excluye temporalmente el resto. Al reactivar o eliminar, volver a comprobar la vigencia de los recursos antes de anunciarlos.

**R228.2** [M25] Desde el recuerdo abrir la conversación o la ejecución que lo originó en el proyecto activo. Las decisiones de una tarea proceden de una ejecución. Las de la persona proceden del chat. Conservar los identificadores técnicos en el detalle y permitir consultar las ejecuciones adicionales de un procedimiento. Si la conversación ya es la actual, volver a ella. Evitar el salto a otra mientras hay un trabajo activo, y conservar borradores y panel ante un error de selección.

**R228.3** [M25] Distinguir vigencia y uso. Mostrar evidencia del encargo abierto exclusivamente para identificadores acreditados por una respuesta local o por el contexto de una consulta de coordinación completada. Incluir únicamente líneas que superaron filtrado, deduplicación y presupuesto. No inferir el uso del contenido a partir de palabras coincidentes, ni atribuirlo a especialistas. Una consulta sin respuesta y una sesión antigua sin datos carecen de marca.

**R228.4** [M25] Conservar en el chat únicamente referencias de uso relativas al encargo actual. No copiar los textos recuperados a los metadatos ni los identificadores al prompt. Un nuevo encargo reinicia las referencias. Mantener compatibles los chats anteriores, la resolución local y los límites de contexto y consumo.

## Implementación y verificación

[RecallPanel](../packages/ui/src/shell/RecallPanel.tsx) conserva la búsqueda y el filtro al abrir el detalle de procedencia. La vigencia corresponde a la última lectura del índice al abrir el panel o cambiar su contenido. Al pulsar una procedencia, el proyecto comprueba el identificador de destino.

[TeamSession](../packages/runtime/src/team-session.ts) registra en `recallUsage` los identificadores utilizados en la resolución local o en el contexto de consultas nuevas. Una reanudación conserva solo las referencias acreditadas anteriormente. Los indicadores acreditan entrega al coordinador o resolución directa. No afirman que el modelo haya seguido una instrucción concreta ni permiten reconstruir recuerdos eliminados.

- [Pruebas de interfaz](../packages/ui/test/chat-explorers.test.tsx) con una preferencia sustituida, un procedimiento de varios orígenes y una conversación ocupada.
- [Pruebas del escritorio](../apps/desktop/test/studio.test.ts) con un recurso modificado, reactivación, olvido y respuestas locales inequívocas.
- [Selección de recuerdos](../packages/core/test/recall.test.ts) y [sesión](../packages/runtime/test/team.test.ts) con duplicados, presupuestos, fallos y reanudación.
