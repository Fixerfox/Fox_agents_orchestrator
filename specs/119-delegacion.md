# SPEC-119 · Delegación y comunicación

**R119.1** [M23] Se admiten subtareas con padre, dependencias, máximo de profundidad, concurrencia y lista de agentes permitidos. No se admiten ciclos, agentes inventados, permisos superiores ni ejecución ilimitada.

**R119.2** [M23] Las solicitudes de información y propuestas de subtareas viajan como registros. El coordinador decide qué lanzar en la siguiente tanda y puede devolver la respuesta al solicitante. El intercambio entre ramas paralelas se confirma al finalizar la tanda para preservar R72. No se leen archivos provisionales de una rama vecina.

## Diseño y límites

El coordinador devuelve work, ask o finish. Una acción work contiene tareas con agentId, task y, opcionalmente, parent y dependsOn. El motor asigna los identificadores. Una dependencia de la misma tanda es inválida. El padre debe existir y se añade a las dependencias. Se admiten entre una y ocho tareas por tanda, de una a ocho tandas y de cero a cinco niveles de delegación. Las solicitudes se expresan mediante requests y suggestedTasks. La decisión de delegar corresponde al coordinador.
