# SPEC-222 · Corregir bloqueos desde el lanzamiento de un diagrama

**Estado** Implementada · **Hito** M24 · **Prioridad** P2, media

## Problema verificado

El Diseñador ya disponía de un contador de problemas en [Toolbar](../packages/ui/src/shell/Toolbar.tsx). Sin embargo, [LaunchDialog](../packages/ui/src/runs/LaunchDialog.tsx) reducía la validación a un valor booleano. [RunDialog](../packages/ui/src/runs/RunDialog.tsx) pedía corregir los problemas sin localizarlos. Desde Trabajos, el diagrama a lanzar puede ser distinto del que muestra el editor.

## Recorrido

**Antes.** Tras introducir una orden, la persona ve que el lanzamiento está bloqueado. Cierra el diálogo, localiza el diagrama y busca qué debe corregir.

**Ahora.** El diálogo identifica los errores del diagrama elegido. «Ir al problema» abre la ubicación concreta. Tras editarla, «Volver al lanzamiento» recupera la orden y presenta la validación actualizada. La persona decide cuándo ejecutar.

## Requisitos

**R222.1** [M24] Reutilizar [la validación del motor](../packages/core/src/diagrams/validation.ts) y [el modelo de problemas del editor](../packages/editor/src/problems.ts) sobre el diagrama elegido para lanzar. Desglosar bloqueos y advertencias con causa y ubicación. Mostrar el nombre del nodo y el recorrido de subdiagramas cuando existan. Un aviso por sí solo no bloquea la ejecución.

**R222.2** [M24] Permitir ir directamente al primer bloqueo y elegir cualquiera de los demás. En Trabajos, ofrecer «Revisar lanzamiento» también en los diagramas bloqueados, junto a la reparación directa en el Diseñador. Cuando exista una ubicación válida, abrir el diagrama correcto, centrar el nodo en el espacio visible junto al inspector y enfocar su editor. Cuando falten posiciones guardadas, separar visualmente estos pasos sin modificar el documento ni mover los pasos ya colocados. Para un problema general, mostrar la causa y abrir el nivel correspondiente sin inventar un nodo. Mantener las protecciones existentes ante cambios sin guardar, versiones fijadas o recursos de solo lectura.

**R222.3** [M24] Al volver, restaurar la orden y las opciones de lanzamiento compatibles del mismo proyecto y diagrama. Volver a validar el diagrama, la disponibilidad de los adjuntos, el destino y las restricciones de la rama. Si una selección ya no existe, identificarla y pedir que se revise antes de ejecutar. No recuperar adjuntos de otro proyecto ni iniciar una ejecución automáticamente.

**R222.4** [M24] Ofrecer navegación completa con Tab e Intro y anunciar la cantidad de bloqueos y avisos sin depender del color. Al volver, enfocar el siguiente bloqueo o la acción de lanzamiento. Cuando haya un bloqueo, ni el botón ni el atajo de teclado podrán invocar el arranque.

## Límites y privacidad

Mantener el selector de motor y la ubicación del proyecto existentes. No crear un segundo validador ni ejecutar herramientas o modelos para comprobar la estructura. Retener temporalmente en memoria la orden y los identificadores de adjuntos durante la corrección. No registrar texto del encargo, rutas absolutas ni contenidos de archivos en el diagnóstico.

## Implementación y límites

- [launchProblems](../packages/ui/src/runs/launchProblems.ts) reutiliza `computeProblems` con la severidad de ejecución. Los problemas de `validateDiagram` bloquean el arranque, incluidos pasos inalcanzables que durante el montaje se señalan en ámbar. Los avisos adicionales del editor permiten ejecutar.
- El recorrido carga cada subdiagrama una vez y muestra la primera ruta equivalente por documento, profundidad y condición de edición. Respeta los ocho niveles predeterminados del motor. El [adaptador actual](../packages/runtime/src/engine.ts) resuelve la copia guardada por identificador. En una referencia con versión fijada, el salto conduce al nodo que la contiene. La comprobación previa no garantiza acceso a una versión histórica.
- [useLaunchRepair](../packages/ui/src/runs/useLaunchRepair.ts) conserva un lanzamiento pendiente en memoria por apertura de proyecto. El borrador desaparece al descartarlo, cambiar de proyecto o cerrar la aplicación. Al regresar se comprueban de nuevo el destino, el diagrama, la rama y los archivos. El canal `input:check` devuelve solo las selecciones ausentes entre las solicitadas. El arranque mantiene sus propias comprobaciones para los cambios posteriores.

## Verificación

- [launch-repair.test.tsx](../packages/ui/test/launch-repair.test.tsx) recorre Trabajos → Diseñador → lanzamiento con Vitest, jsdom y la API en memoria. Comprueba el foco, los avisos, dos nodos con errores, un problema general, los subdiagramas, la cancelación ante cambios pendientes y el aislamiento entre aperturas del mismo nombre. Simula la pérdida de un adjunto entre dos y verifica la orden, el presupuesto, el archivo conservado y un único arranque al confirmar.
- [run-dialog.test.tsx](../packages/ui/test/run-dialog.test.tsx) comprueba las opciones de cola y observación, las ramas, los fallos de comunicación y el foco al volver al diálogo válido. [run-inputs.test.ts](../apps/desktop/test/run-inputs.test.ts) retira archivos reales de un proyecto temporal y comprueba la validación del canal IPC.
- En una ventana de Electron de 1330 × 910 con la API en memoria se abrió «Revisar lanzamiento» desde Trabajos. El segundo bloqueo enfocó «Tarifas». Su centro coincidió con el del lienzo visible (651, 532) después de abrir el inspector. «Volver al lanzamiento» conservó la orden y no hubo arranques. La verificación no llamó a proveedores.
