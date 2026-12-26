# SPEC-221 · Protección de mensajes sin enviar

**Estado** Implementada · **Hito** M24 · **Prioridad** P1, alta

## Problema verificado

[TeamPanel](../packages/ui/src/shell/TeamPanel.tsx) guardaba el texto en el componente y consultaba si se deseaba descartarlo al crear o elegir una conversación. En [StudioPanel](../packages/ui/src/shell/StudioPanel.tsx), la cruz de cierre y Escape podían desmontar el diálogo sin pasar por aquella comprobación. El cambio de proyecto puede recargar la ventana.

## Recorrido

**Antes.** Una persona redacta una petición, cierra Chat para consultar el diagrama y al volver tiene que reconstruir el texto.

**Ahora.** Al regresar a la misma conversación encuentra su mensaje sin enviar y la posición del cursor. Si la siguiente acción obliga a recargar la ventana, puede volver al mensaje o confirmar su descarte de forma explícita.

## Requisitos

**R221.1** [M24] Conservar en memoria del renderer el texto y la selección del editor de mensajes al cerrar Chat, pulsar Escape o cambiar de sección. Separar mediante identificadores estables el proyecto y la conversación. Mantener un espacio distinto para el primer mensaje de una conversación nueva. Si cambia el destinatario o el propósito del campo, ofrecer la recuperación antes de insertar el borrador.

**R221.2** [M24] Al volver al mismo destino, restaurar el texto exacto, incluidos saltos de línea, y la selección. Identificar «Borrador recuperado» con un aviso discreto y una acción para descartarlo. Un cambio de conversación dentro de la ventana preserva el borrador de origen y nunca lo traslada a la de destino.

**R221.3** [M24] Vaciar únicamente la versión del texto correspondiente a un envío confirmado o a un descarte explícito. Ante fallo, cancelación o respuesta tardía, conservar cualquier edición posterior. Restituir texto no inicia acciones de contexto, envío, aprobación ni ejecución.

**R221.4** [M24] Antes de una operación controlada por la aplicación que recargue la ventana o elimine una conversación, integrar en la confirmación existente el número de borradores que se perderán. Permitir volver o descartar y continuar. Volver será la opción inicial y la de Escape. Al volver, restituir foco y selección en el campo. Identificar el destino mediante un nombre accesible sin leer en voz alta el texto privado.

## Límites y privacidad

El alcance es el editor de mensajes del chat del orquestador. No incluye los formularios de contexto, respuestas a preguntas de nodos, terminales ni el asistente lateral. El texto se conserva únicamente en memoria de la ventana actual. No escribirlo en almacenamiento del navegador, archivos, registro de eventos, memoria de proyecto ni telemetría. No se ofrece recuperación tras un fallo del proceso o una recarga forzada.

## Implementación

[chatDrafts.ts](../packages/ui/src/shell/chatDrafts.ts) conserva el texto, los extremos de la selección y su dirección. Cada edición tiene identidad propia, incluso si se vuelve a escribir lo mismo. La clave combina proyecto, hilo y propósito. El primer mensaje pendiente tiene su propio espacio y aparece identificado en «Nuevo chat» si el envío anterior ya creó un hilo. Cuando cambia el propósito, «Recuperar borrador» requiere una acción deliberada. Si el límite del nuevo campo es menor, se conserva todo el texto y se pide acortarlo antes del envío.

[DraftGuard](../packages/ui/src/shell/DraftGuard.tsx) protege las dos rutas de recarga, desde Inicio y desde el espacio de trabajo o Chat. Si se cancela el selector de carpeta, se conserva el borrador. «Volver» devuelve el foco al editor. El acceso desde la barra lateral prioriza una solicitud de intervención pendiente según SPEC-220. La aplicación aún no ofrece una acción de eliminar una conversación.

## Verificación

- [chat-drafts.test.tsx](../packages/ui/test/chat-drafts.test.tsx) cubre el aislamiento entre proyectos homónimos, hilos y mensajes nuevos, los cierres sucesivos, los cambios de sección y propósito, el cursor y la selección, el descarte, el fallo, la cancelación, la respuesta tardía, el aviso de recarga y la ausencia de escritura en el almacenamiento del navegador.
- [test-studio-mcp.mjs](../scripts/test-studio-mcp.mjs) pasó en Electron con el motor simulado mediante `npm run test:studio`. Escribe dos líneas, cierra y abre el chat, comprueba el recuento al abrir una carpeta, pulsa Escape desde «Volver», verifica el foco y el contenido recuperado, y descarta el mensaje. La posición y dirección de la selección se comprueban en Vitest. No se usó Playwright ni se llamó a un proveedor de IA.
