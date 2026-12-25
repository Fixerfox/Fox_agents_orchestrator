# SPEC-195 · Entregas concisas

## Requisitos y aceptación

**R195.1** [M23] Pedir a los especialistas de chat un resumen sin duplicar outputs ni transcribir archivos. Mantener contratos completos, evidencias, incidencias y entregables solicitados. No truncar datos para ahorrar.

**R195.2** [M23] Si la proyección al coordinador pierde campos de la última auditoría, recuperar su contrato íntegro dentro del mismo presupuesto sustituyendo en la vista campos voluminosos ya recibidos por consumidores anteriores por sus nombres. Preservar el registro, el envío original, las incidencias, alertas y entregas no consumidas. Si no puede recuperarse íntegro, mantener la vista conservadora. Reproducir la segunda ejecución de Oficio con sus registros originales.

## Validación

El test de regresión compara entregas idénticas, distintas y ausentes. El segundo Oficio contenía un veredicto de auditoría dentro de un objeto de salidas de 7.361 caracteres. La vista resumida solo conservaba el campo de incidencias y el coordinador solicitó la auditoría de nuevo. La reproducción recupera ambos campos dentro del presupuesto de 16.000 caracteres para registros. Se conserva la referencia a los campos ya consumidos, el resumen y las reservas. La recuperación no autoriza a reutilizar campos adicionales.
