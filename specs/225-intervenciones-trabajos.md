# SPEC-225 · De Trabajos a la intervención pendiente

**Estado** Implementada · **Hito** M25 · **Prioridad** P1

## Problema y recorrido

En Trabajos, los contadores de una tarjeta solo informan. Además, «En marcha» y «En cola» abren la misma lista. Una persona que busca un informe y detecta una pregunta debe localizar otra vez el diagrama en Ejecuciones.

Desde el resultado de la búsqueda se puede ir directamente a la pregunta, distinguir las ejecuciones en marcha de la cola y regresar a la misma búsqueda. El ámbito es el proyecto abierto y, desde una tarjeta, su diagrama.

## Requisitos

**R225.1** [M25] Convertir los indicadores de actividad de cada trabajo en botones con nombre accesible y activación mediante ratón, Intro o Espacio. «En marcha» y «En cola» acotan las listas al estado elegido. Desde la banda se mantienen los criterios de SPEC-052, contando ejecuciones que requieren atención aparte de las que avanzan. Desde una tarjeta se restringe además al diagrama indicado.

**R225.2** [M25] Abrir «Te necesitan» en la bandeja de preguntas pendientes. Si solo hay una, llevar el foco a su texto o abrir su lector para las preguntas extensas. Si hay varias, mostrar el grupo completo del ámbito indicado y su procedencia. Cada respuesta identifica ejecución y pregunta, incluso si dos ejecuciones usan el mismo identificador de pregunta. Abrir la bandeja nunca responde, lanza, aprueba ni cancela.

**R225.3** [M25] Indicar el filtro aplicado, permitir quitarlo y actualizarlo al cambiar la actividad. Cuando una espera desaparece, retirar su pregunta sin mostrar una de otro diagrama. Mantener el ámbito al volver desde el detalle y ofrecer un regreso directo a Trabajos. Recordar la búsqueda durante la apertura del proyecto, incluso al navegar mediante el menú lateral, y aislarla de aperturas posteriores.

## Límites

Se reutilizan el índice de ejecución, las preguntas y el refresco del proyecto. Las preguntas del coordinador del chat mantienen su entrada propia de SPEC-220. El indicador «Terminadas (24 h)» conserva el acceso al histórico.

## Verificación

[Pruebas de intervenciones](../packages/ui/test/interventions.test.tsx) con tres preguntas repartidas entre dos diagramas, identificadores coincidentes, navegación mediante Intro y filtros de cola y actividad. Recorrido adicional en Electron con datos simulados, comprobando el foco inicial y la vuelta a Trabajos.
