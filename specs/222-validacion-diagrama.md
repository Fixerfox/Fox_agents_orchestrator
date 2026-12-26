# SPEC-222 · Corregir bloqueos desde el lanzamiento de un diagrama

**Estado** Borrador · **Hito** M24 · **Prioridad** P2, media

## Problema verificado

El Diseñador ya dispone de un contador de problemas en [Toolbar](../packages/ui/src/shell/Toolbar.tsx). Sin embargo, [LaunchDialog](../packages/ui/src/runs/LaunchDialog.tsx) reduce la validación del diagrama elegido a un valor booleano. [RunDialog](../packages/ui/src/runs/RunDialog.tsx) muestra el proyecto y el motor, pero el aviso de diagrama inválido solo pide corregir los problemas. Desde Trabajos, el diagrama a lanzar puede ser distinto del que muestra el editor.

## Recorrido

**Antes.** Tras introducir una orden, la persona ve que el lanzamiento está bloqueado. Cierra el diálogo, localiza el diagrama y busca qué debe corregir.

**Propuesta.** El diálogo identifica los errores del diagrama elegido. «Ir al problema» abre la ubicación concreta. Tras editarla, «Volver al lanzamiento» recupera la orden y presenta la validación actualizada. La persona decide cuándo ejecutar.

## Requisitos

**R222.1** [M24] Reutilizar [la validación del motor](../packages/core/src/diagrams/validation.ts) y [el modelo de problemas del editor](../packages/editor/src/problems.ts) sobre el diagrama elegido para lanzar. Desglosar bloqueos y advertencias con causa y ubicación. Mostrar el nombre del nodo y el recorrido de subdiagramas cuando existan. Un aviso por sí solo no bloquea la ejecución.

**R222.2** [M24] Permitir ir directamente al primer bloqueo y elegir cualquiera de los demás. Cuando exista una ubicación válida, abrir el diagrama correcto, centrar el nodo y enfocar su editor. Para un problema general, mostrar la causa y abrir el nivel correspondiente sin inventar un nodo. Mantener las protecciones existentes ante cambios sin guardar, versiones fijadas o recursos de solo lectura.

**R222.3** [M24] Al volver, restaurar la orden y las opciones de lanzamiento compatibles del mismo proyecto y diagrama. Volver a validar el diagrama, la disponibilidad de los adjuntos, el destino y las restricciones de la rama. Si una selección ya no existe, identificarla y pedir que se revise antes de ejecutar. No recuperar adjuntos de otro proyecto ni iniciar una ejecución automáticamente.

**R222.4** [M24] Ofrecer navegación completa con Tab e Intro y anunciar la cantidad de bloqueos y avisos sin depender del color. Al volver, enfocar el siguiente bloqueo o la acción de lanzamiento. Cuando haya un bloqueo, ni el botón ni el atajo de teclado podrán invocar el arranque.

## Límites y privacidad

Mantener el selector de motor y la ubicación del proyecto existentes. No crear un segundo validador ni ejecutar herramientas o modelos para comprobar la estructura. Retener temporalmente en memoria la orden y los identificadores de adjuntos durante la corrección. No registrar texto del encargo, rutas absolutas ni contenidos de archivos en el diagnóstico.

## Aceptación y pruebas propuestas

- En [run-dialog.test.tsx](../packages/ui/test/run-dialog.test.tsx), simular un aviso, dos errores en nodos diferentes y un error de diagrama. Contrastar las causas con el validador. Probar activación por botón y atajo, con cero arranques bloqueados y un único arranque al confirmar una versión válida.
- Desde Trabajos, lanzar B mientras se edita A. Con Playwright y motor simulado, comprobar que el foco llega al nodo de B y que cancelar la salida de A no descarta cambios. Probar un subdiagrama y un error sin nodo.
- Corregir y volver con una orden, dos adjuntos y un límite opcional. Retirar un adjunto durante la edición y verificar que se avisa sin perder el otro. Las comprobaciones previas deben consumir cero tokens.
