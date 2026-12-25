# SPEC-166 · Supervisión conjunta de entregas independientes

## Contrato y aceptación

**R166.1** [M23] Agrupar dos revisiones de texto de solo lectura de la misma tanda paralela, sin herramientas, efectos ni correcciones. Mantener el criterio íntegro por paso y vincular cada respuesta a su identificador.

**R166.2** [M23] Ante espera agotada, error de formato o reservas sobre la independencia volver a revisión individual. Contabilizar una sola vez cada consulta. Conservar verificación global, alertas y cancelación.

## Revisión y límites

El lote tiene ámbito de ejecución y espera acotada para evitar bloquear colas de concurrencia uno. No agrupar revisiones con archivos ni subagentes.
