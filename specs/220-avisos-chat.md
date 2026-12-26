# SPEC-220 · Avisos del chat al navegar

**Estado** Implementada · **Hito** M24 · **Prioridad** P1, alta

## Problema verificado

El contador de preguntas de Ejecuciones dejaba fuera las aprobaciones del coordinador. [TeamPanel](../packages/ui/src/shell/TeamPanel.tsx) consultaba el equipo solo mientras estaba montado. Al cerrar el diálogo, una aprobación podía quedar pendiente sin indicación en el botón Chat.

## Recorrido

**Antes.** Una persona envía un encargo guiado, cierra Chat y vuelve al Diseñador. Debe volver a abrir el chat para descubrir si el reparto espera aprobación.

**Ahora.** El botón Chat indica que el encargo de este proyecto necesita aprobación. Al activarlo se abre la conversación afectada y el foco llega a la solicitud. La persona puede leerla y decidir. Al resolverla, el botón muestra el estado actualizado.

## Requisitos

**R220.1** [M24] Indicar en el botón Chat el estado del encargo del proyecto activo. Distinguir trabajo en curso, aprobación, pregunta, pausa y bloqueo con texto accesible e icono. Reservar la marca de atención para aprobaciones, preguntas y bloqueos pendientes de consultar. Un bloqueo ya consultado conserva su estado sin volver a generar el aviso.

**R220.2** [M24] Reflejar las transiciones en un máximo de tres segundos con la ventana activa y el servicio local disponible. Reutilizar una única fuente compartida del estado. Como máximo una consulta de estado en vuelo por proyecto. Al cambiar de proyecto o conversación, descartar resultados tardíos y limpiar sus indicadores. Si falla la actualización, señalar el estado desconocido sin dar el trabajo por completado.

**R220.3** [M24] Una sola activación mediante ratón, Intro o Espacio abre la solicitud pendiente más antigua o el motivo del bloqueo. Mantener el acceso a las demás solicitudes. Cerrar el diálogo devuelve el foco al botón Chat. Abrir o cerrar nunca aprueba, contesta, cancela ni relanza tareas.

**R220.4** [M24] Anunciar cada transición una sola vez mediante una región de estado discreta, sin mover el foco ni interrumpir la edición. Mostrar solo estado y cantidad en la barra y el aviso. Evitar contenidos de mensajes, rutas, datos privados y notificaciones externas. Conservar la bandeja de Ejecuciones y evitar sumar dos veces la misma pregunta.

## Implementación y límites

[ChatMonitor](../packages/ui/src/shell/chatNotice.ts) coordina una lectura cada 1,4 segundos por apertura del proyecto. Con Chat cerrado, [AppParts](../packages/ui/src/shell/AppParts.tsx) usa la acción de lectura `chatStatus` del [servicio de escritorio](../apps/desktop/src/main/handlers/studio.ts). Con Chat abierto, el panel aporta el resumen de su propia consulta. La primera consulta sin sesión activa puede leer el último chat guardado. Las siguientes reutilizan su resumen. La barra no recibe transcripciones ni reconstruye los eventos de la ejecución.

[NavRail](../packages/ui/src/shell/NavRail.tsx) conserva el nombre «Chat» y añade estado, icono y cantidad de preguntas. El marcador de bloqueo consultado usa el identificador de conversación y la longitud de su historial. Solo vive en memoria durante la apertura actual del proyecto. Al recargar o volver a abrir el proyecto puede volver a aparecer. Las notificaciones se limitan a la ventana activa. El plazo depende de que responda el servicio local y de que la ventana pueda ejecutar sus temporizadores.

## Verificación

- [chat-notice.test.tsx](../packages/ui/test/chat-notice.test.tsx) verificó con reloj simulado las transiciones en 1,5 segundos, cinco actualizaciones sin duplicar anuncios, dos preguntas, fallos y recuperación, lecturas tardías y cambios de conversación. Las pruebas de interacción cubren ratón, Intro, Espacio, devolución de foco y una aprobación explícita con Tab e Intro.
- [studio.test.ts](../apps/desktop/test/studio.test.ts) verificó el formato reducido de la respuesta IPC y el aislamiento entre dos proyectos. Las siete suites de navegación, chat, borradores, escritorio y contratos pasaron 52 pruebas con dobles locales, sin llamadas a proveedores.
- [test-studio-mcp.mjs](../scripts/test-studio-mcp.mjs) pasó en Electron con motor simulado. La espera del aviso de aprobación fue de 982 ms en esa ejecución. Se verificaron el foco sobre la propuesta y el retorno al botón sin aprobar. La prueba de teclado usa Vitest y `userEvent`. La región accesible se verifica en el DOM, sin un lector de pantalla físico.
