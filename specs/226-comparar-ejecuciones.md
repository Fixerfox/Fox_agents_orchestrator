# SPEC-226 · Comparar dos ejecuciones desde el historial

**Estado** Implementada · **Hito** M25 · **Prioridad** P1

## Problema y recorrido

El historial indica el consumo sin lecturas de caché y los reintentos, pero investigar un ahorro obliga a abrir ejecuciones por separado. Una comparación útil debe indicar si los controles y las condiciones cambiaron. La ausencia de una comprobación tampoco implica que el resultado sea correcto.

Se eligen dos ejecuciones cerradas en orden de referencia y candidata. Se muestran juntas las mediciones, sus diferencias y la evidencia registrada. La comparación se puede cerrar sin perder filtros ni abrir o ejecutar un trabajo.

## Requisitos

**R226.1** [M25] Admitir dos ejecuciones distintas del proyecto abierto que ya no están en marcha. Mantener el orden de selección aunque cambie la búsqueda y ofrecer retirada, limpieza y acceso al detalle. Pulsar la selección debe ser independiente de abrir la fila.

**R226.2** [M25] Mostrar por ejecución y como diferencia entre candidata y referencia la duración, las solicitudes de agentes, turnos comunicados por el proveedor, reintentos, tokens brutos, entrada total, lecturas de caché, entrada nueva, salida y tokens sin lecturas de caché. Los brutos suman entrada y salida. La entrada nueva descuenta una sola vez la caché. No extrapolar un consumo hipotético, ni inventar ceros para tiempos o mediciones desconocidos. Si faltan turnos en alguna medición, se desconoce el total.

**R226.3** [M25] Mostrar los modelos registrados y advertir si difieren las entradas, los diagramas o las versiones guardadas del flujo y sus subdiagramas. Comparar las instantáneas de cada ejecución, sin sustituirlas por la configuración actual. Distinguir condiciones desconocidas de diferencias comprobadas.

**R226.4** [M25] Comparar los resultados de controles por paso y ruta, comprobaciones del verificador, dictamen final del supervisor y entregables cuando existan. Distinguir aprobados, fallidos y sin evidencia. Destacar los controles que se superaban y ahora faltan o fallan, y las revisiones humanas pendientes. No asignar una puntuación subjetiva ni declarar ganadora una ejecución por consumir menos.

**R226.5** [M25] Consultar los registros de las dos ejecuciones solo a petición, mediante IPC validado de lectura. Sin nuevas suscripciones, rutas absolutas, transcripciones ni invocaciones a agentes. Ignorar resultados tardíos tras cambiar la pareja o cerrar la vista. Ante datos ausentes o errores, identificar los límites de la comparación y conservar el acceso a la lista.

## Límites

Las versiones se contrastan por contenido de las instantáneas registradas, sin confundir versión de esquema con revisión del flujo. La entrada comparable es la que quedó registrada al iniciar el flujo. El historial puede contener datos parciales o anonimizados. Los controles reflejan la evidencia registrada. El consumo usa el mismo ámbito que el historial, los eventos de uso de agentes. Las consultas independientes del observador quedan fuera de ese agregado.

## Verificación

[Proyección y contrato](../packages/editor/test/comparison.test.ts), [lectura de ejecuciones](../packages/runtime/test/runtime.test.ts) y [recorrido de interfaz](../packages/ui/test/history-comparison.test.tsx). En Electron se comprobaron la selección A/B, los dos tamaños de ventana y la detección de una prueba fallida junto a una ejecución más rápida, con registros simulados.
