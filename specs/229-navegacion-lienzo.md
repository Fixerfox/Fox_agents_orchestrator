# SPEC-229 · Orientación en diagramas grandes y saltos a bloqueos

**Estado** Implementada · **Hito** M25 · **Prioridad** P2

## Problema y recorrido

Encajar conserva el tamaño legible de las tarjetas. Por ello un diagrama extenso puede tener ramas fuera del área visible. Al desplazarse desde una pregunta hasta la siguiente se pierde la posición inicial. Un seguimiento automático interrumpiría la lectura.

La persona abre el minimapa mientras diseña o revisa una ejecución. Durante la ejecución identifica las ramas activas y salta a los pasos que necesitan atención. Al terminar el recorrido recupera su punto de partida.

## Requisitos

**R229.1** [M25] Cuando al menos un paso quede fuera del área visible del diseñador o de la ejecución, ofrecer un minimapa opcional del nivel actual con desplazamiento y zoom. Mantener el control de cierre si se encaja todo con el mapa abierto. Conservar los controles habituales y la escala mínima de lectura al encajar.

**R229.2** [M25] Distinguir en el minimapa los pasos en curso, con pregunta y con fallo. Resaltar en el lienzo las ramas que llegan a los pasos activos por conexiones efectivamente recorridas. Respetar el nivel, las bifurcaciones y los ciclos. Conservar los estados textuales y evitar animar rutas inactivas.

**R229.3** [M25] En la ejecución, permitir recorrer las preguntas abiertas y los fallos por su clave completa, incluidas las de niveles internos. Priorizar las preguntas, evitar duplicados, indicar el destino y no responder ni reintentar al saltar. Actualizar los destinos con los eventos sin desplazar por sí solos la vista.

**R229.4** [M25] Guardar en el primer salto el nivel, el desplazamiento, la escala y la selección. «Volver a mi vista» recupera esa posición incluso tras varios saltos o si desaparece la última pregunta. No arrastrar esta referencia a otra ejecución. Usar controles con nombre accesible y activación mediante teclado.

## Criterios de revisión

Comprobar un diagrama de 40 pasos, dos preguntas activas y la recuperación de una vista alejada del paso seleccionado. Verificar los casos sin bloqueos, con pasos de igual identificador en dos niveles y con un ciclo. El minimapa no modifica la sesión ni la serialización del diagrama.

## Implementación y límites

[CanvasOrientation](../packages/ui/src/diagrams/CanvasOrientation.tsx) utiliza el área visible y las medidas de las tarjetas de React Flow. [RunNavigator](../packages/ui/src/runs/RunNavigator.tsx) conserva la vista mientras esté montada la ejecución. Excluye pasos sin representación en el diagrama disponible. Una rama resaltada indica conexiones ya recorridas hacia una tarea activa. El historial de aristas no distingue todas las vueltas de un bucle.

[Pruebas del lienzo](../packages/ui/test/canvas-orientation.test.tsx) y comprobación con datos simulados en Electron, con dos saltos y vuelta a la posición y selección originales.
