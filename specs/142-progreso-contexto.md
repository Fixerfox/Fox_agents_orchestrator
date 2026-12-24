# SPEC-142 · Progreso y recuperación de contexto

**R142.1** [M23] Al coordinar, priorizar las entregas del encargo actual frente a los registros de encargos anteriores. Mantener el acceso a entregas históricas por identificador y conservar la selección de campos. Evitar repetir en el contexto de la misma tanda el discurso de planificación que ya tiene tareas y resultados registrados.

**R142.2** [M23] Recuperar memoria según objetivo y aclaraciones recientes del usuario. Descartar duplicados y saltar entradas que no caben antes de contar las seis disponibles. Mantener límites, aislamiento y filtros de secretos.

**R142.3** [M23] Ante una repetición inmediata de una tarea verificada sin incidencias ni entradas nuevas, devolver el identificador de la entrega al coordinador para reutilizarla o justificar la repetición. Una sola reparación presupuestada, sin aprobar trabajo automáticamente. Respetar correcciones, encargos nuevos, revisiones y cambios de entradas.

**R142.4** [M23] La calidad se juzga según la finalidad, contexto y restricciones del encargo. Ponytail simplifica solo la implementación. Conservar los controles de verificación y no bloquear por preferencias subjetivas.

## Revisión
Se reutilizan los registros existentes sin otro modelo ni almacenamiento. No se infiere que dos tareas parecidas sean idénticas. La vista resumida no modifica el historial persistido.
