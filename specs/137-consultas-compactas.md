# SPEC-137 · Consultas agrupadas y contexto compacto

**R137.1** [M23] Codex puede combinar en un turno hasta doce consultas independientes de Read y Glob disponibles. Se rechazan escrituras, lotes anidados y herramientas no autorizadas antes de iniciar el lote. Se conserva cada evento, permiso, error y cancelación. Se informa de consultas pendientes al alcanzar 24.000 caracteres.

**R137.2** [M23] Read permite buscar hasta doce literales en una pasada sin repetir líneas que cumplan varios filtros. Conserva el orden, la paginación, las coincidencias repetidas en líneas distintas y los permisos.

**R137.3** [M23] El perfil compacto cubre también agentes Codex de solo lectura y verificaciones con archivos. Mantiene contexto, criterios, skills y herramientas asignadas. Se conserva el perfil de programación de quien escribe. Actualiza R134.4.

**R137.4** [M23] Enviar resultados JSON completos como datos sin volver a escapar cada nivel. Conservar con exactitud números, cadenas y objetos. Comparar llamadas y tamaño de contexto acumulado con una consulta equivalente secuencial.

## Revisión
Se agrupan observaciones locales independientes. Las escrituras y llamadas externas siguen su protocolo individual. El lote se procesa en orden para conservar el control sobre permisos y evitar lecturas posteriores a una cancelación.
