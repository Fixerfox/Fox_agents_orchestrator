# SPEC-224 · Mapa de agentes y progreso del chat

**Estado** Implementada · **Hito** M25

## Problema y recorrido

Con dos plazas y tres tareas, Inventario ya terminó, Tarifas consulta el precio y Pedido necesita ambos datos. La conversación anunciaba tres tareas en paralelo. Además, una espera de escritura por el mismo archivo aparecía en el mapa como si el paso pudiera comenzar. En otras conversaciones el mapa tomaba el primer resultado y el hilo el último.

La persona abre la tanda, localiza la tarea que espera, inspecciona el dato pendiente y sigue el vínculo hasta el responsable. Si llega una pregunta, responde desde la ficha o el hilo. Al volver puede comprobar qué se entregó. El árbol de delegación de SPEC-133 se conserva como lista.

## Requisitos

**R224.1** [M25] Compartir una única lectura del progreso entre hilo, mapa y lista. Contar tareas por estado en cada tanda. Nunca inferir simultaneidad del número de tareas. Distinguir actividad, pregunta, pausa, espera por datos o recurso, cola acreditada y fin. Ante datos insuficientes indicar «Sin datos». Una tanda rechazada no invalida el hecho de que un agente terminó. Mostrar la última evidencia del paso por secuencia y distinguir intentos previos, cancelaciones y tareas sin iniciar.

**R224.2** [M25] Permitir alternar entre un grafo de la tanda y la lista jerárquica de la conversación, seleccionar agentes por ratón o teclado y recorrer dependencias en ambos sentidos, incluso entre tandas. Conservar la selección y la indicación en curso al refrescar. Identificar con texto e icono cada estado y diferenciar selección de finalización. Mantener el detalle accesible en ventana estrecha y las conexiones visibles sin atravesar nodos intermedios.

**R224.3** [M25] Representar los campos seleccionados tanto en entregas anteriores como en la misma tanda. Distinguir pendiente, disponible y recibido según los registros. Un contrato o un JSON preparado por sí solos no acreditan el envío. No revelar campos extra de la fuente. Diferenciar revisión, sustitución y delegación. Si faltan datos o el registro es ilegible, mantener acceso a la tarea sin inventar entregas.

**R224.4** [M25] Representar el orden de acceso a recursos incluso cuando no hay entrega. Indicar el agente que precede y el archivo o servidor compartido si constan. Conservar por separado el vínculo de datos cuando coinciden ambas relaciones. Mostrar fallos de los predecesores sin anunciarlos como recursos libres.

**R224.5** [M25] Permitir saltar del hilo a la tarea y responder a una pregunta pendiente desde su detalle usando la misma operación, destinatario y texto en edición que en conversación. Elegir una opción, navegar o refrescar no envía la respuesta. Al volver al hilo, recuperar la posición de lectura o seguir al final si ya se estaba allí. Retirar el formulario al resolverse la pregunta. Conservar el envío de indicaciones, los controles de permisos, la decisión del coordinador y la separación por conversación.

## Verificación

[Pruebas de progreso](../packages/ui/test/team-progress.test.tsx) con dependencias simultáneas y de tandas anteriores, esperas por escritura y MCP, intentos, registro incompleto, pausa, cancelación, respuesta a un único destinatario y cambio de vista. En Electron se repitieron los dos escenarios iniciales con registros simulados. Ambos mostraron una tarea activa y otra en espera, con el campo o recurso correspondiente.

El mapa representa la tanda seleccionada. Los enlaces entre tandas se recorren desde el detalle y la lista abarca el hilo completo. Los registros antiguos sin actividad suficiente quedan sin clasificar. Las esperas internas que el motor no publica tampoco se infieren del tiempo transcurrido.
