# SPEC-220 · Avisos del chat al navegar

**Estado** Borrador · **Hito** M24 · **Prioridad** P1, alta

## Problema verificado

En [NavRail](../packages/ui/src/shell/NavRail.tsx) y [AppParts](../packages/ui/src/shell/AppParts.tsx) el contador de preguntas pertenece a Ejecuciones. El botón Chat abre el diálogo sin indicar su estado. [TeamPanel](../packages/ui/src/shell/TeamPanel.tsx) consulta el equipo mientras está montado. Al cerrar el diálogo, una aprobación del coordinador puede quedar pendiente sin indicación en ese botón.

## Recorrido

**Antes.** Una persona envía un encargo guiado, cierra Chat y vuelve al Diseñador. Debe volver a abrir el chat para descubrir si el reparto espera aprobación.

**Propuesta.** El botón Chat indica que el encargo de este proyecto necesita aprobación. Al activarlo se abre la conversación afectada y el foco llega a la solicitud. La persona puede leerla y decidir. Al resolverla, el botón recupera su estado normal.

## Requisitos

**R220.1** [M24] Indicar en el botón Chat el estado del encargo del proyecto activo. Distinguir trabajo en curso, aprobación, pregunta, pausa y bloqueo con texto accesible e icono. Reservar la marca de atención para aprobaciones, preguntas y bloqueos pendientes de consultar. Un bloqueo ya consultado conserva su estado sin volver a generar el aviso.

**R220.2** [M24] Reflejar las transiciones en un máximo de tres segundos con la ventana activa y el servicio local disponible. Reutilizar una única fuente compartida del estado. Como máximo una consulta de estado en vuelo por proyecto. Al cambiar de proyecto o conversación, descartar resultados tardíos y limpiar sus indicadores. Si falla la actualización, señalar el estado desconocido sin dar el trabajo por completado.

**R220.3** [M24] Una sola activación mediante ratón, Intro o Espacio abre la solicitud pendiente más antigua o el motivo del bloqueo. Mantener el acceso a las demás solicitudes. Cerrar el diálogo devuelve el foco al botón Chat. Abrir o cerrar nunca aprueba, contesta, cancela ni relanza tareas.

**R220.4** [M24] Anunciar cada transición una sola vez mediante una región de estado discreta, sin mover el foco ni interrumpir la edición. Mostrar solo estado y cantidad en la barra y el aviso. Evitar contenidos de mensajes, rutas, datos privados y notificaciones externas. Conservar la bandeja de Ejecuciones y evitar sumar dos veces la misma pregunta.

## Límites

Se limita a la navegación dentro de la ventana y al proyecto activo. No requiere observar todos los proyectos, conservar transcripciones en la barra ni modificar la planificación.

## Aceptación y pruebas propuestas

- En [nav-order.test.tsx](../packages/ui/test/nav-order.test.tsx) y [team.test.tsx](../packages/ui/test/team.test.tsx), simular con reloj controlado trabajo, aprobación, dos preguntas y cierre. Verificar el límite de tres segundos, una sola consulta simultánea y un anuncio por transición, aunque se repita el mismo estado cinco veces.
- En [chat-project.test.tsx](../packages/ui/test/chat-project.test.tsx), resolver tarde una consulta de A tras pasar a B. El indicador de B y su destino deben seguir intactos. Probar también el fallo del servicio y la recuperación.
- Con Playwright y motor simulado, resolver una aprobación desde el Diseñador usando solo teclado. Comprobar foco, nombre accesible y ausencia de respuestas automáticas. Consumo esperado de IA de las pruebas, cero tokens.
