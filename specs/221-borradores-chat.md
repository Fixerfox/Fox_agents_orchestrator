# SPEC-221 · Protección de mensajes sin enviar

**Estado** Borrador · **Hito** M24 · **Prioridad** P1, alta

## Problema verificado

[TeamPanel](../packages/ui/src/shell/TeamPanel.tsx) guarda el texto en el componente y consulta si se desea descartarlo al crear o elegir una conversación. En [StudioPanel](../packages/ui/src/shell/StudioPanel.tsx), la cruz de cierre y Escape pueden desmontar el diálogo sin pasar por aquella comprobación. El cambio de proyecto advierte de que se perderán borradores y puede recargar la ventana.

## Recorrido

**Antes.** Una persona redacta una petición, cierra Chat para consultar el diagrama y al volver tiene que reconstruir el texto.

**Propuesta.** Al regresar a la misma conversación encuentra su mensaje sin enviar y la posición del cursor. Si la siguiente acción obliga a recargar la ventana, puede volver al mensaje o confirmar su descarte de forma explícita.

## Requisitos

**R221.1** [M24] Conservar en memoria del renderer el texto y la selección del editor de mensajes al cerrar Chat, pulsar Escape o cambiar de sección. Separar mediante identificadores estables el proyecto y la conversación. Mantener un espacio distinto para el primer mensaje de una conversación nueva. Si cambia el destinatario o el propósito del campo, ofrecer la recuperación antes de insertar el borrador.

**R221.2** [M24] Al volver al mismo destino, restaurar el texto exacto, incluidos saltos de línea, y la selección. Identificar «Borrador recuperado» con un aviso discreto y una acción para descartarlo. Un cambio de conversación dentro de la ventana preserva el borrador de origen y nunca lo traslada a la de destino.

**R221.3** [M24] Vaciar únicamente la versión del texto correspondiente a un envío confirmado o a un descarte explícito. Ante fallo, cancelación o respuesta tardía, conservar cualquier edición posterior. Restituir texto no inicia acciones de contexto, envío, aprobación ni ejecución.

**R221.4** [M24] Antes de una operación controlada por la aplicación que recargue la ventana o elimine una conversación, integrar en la confirmación existente el número de borradores que se perderán. Permitir volver o descartar y continuar. Volver será la opción inicial y la de Escape. Al volver, restituir foco y selección en el campo. Identificar el destino mediante un nombre accesible sin leer en voz alta el texto privado.

## Límites y privacidad

El alcance es el editor de mensajes del chat del orquestador. No incluye los formularios de contexto, respuestas a preguntas de nodos, terminales ni el asistente lateral. El texto se conserva únicamente en memoria de la ventana actual. No escribirlo en almacenamiento del navegador, archivos, registro de eventos, memoria de proyecto ni telemetría. No se ofrece recuperación tras un fallo del proceso o una recarga forzada.

## Aceptación y pruebas propuestas

- En [chat-project.test.tsx](../packages/ui/test/chat-project.test.tsx), simular dos proyectos homónimos, dos conversaciones y un mensaje nuevo. Verificar que sus textos nunca se cruzan y que abrir y cerrar el chat tres veces no llama a las acciones de envío.
- En [team.test.tsx](../packages/ui/test/team.test.tsx), controlar una promesa de envío. Probar éxito, fallo y éxito tardío tras seguir editando. Solo un éxito de la misma versión limpia el borrador. Usar un marcador ficticio y comprobar que no aparece en los almacenamientos del navegador.
- En Playwright con motor simulado, redactar dos líneas, mover el cursor, cerrar con Escape, reabrir y cancelar un cambio de proyecto. Verificar texto, selección, foco y nombre accesible. Las pruebas deben consumir cero tokens.
