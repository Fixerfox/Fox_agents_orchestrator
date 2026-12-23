# SPEC-116 · Registros de ejecución

**R116.1** [M23] En ambos modos los eventos producen registros JSON versionados con identidad, ejecución, tarea, agente, procedencia, estado y resultado. Se conservan acciones, decisiones, preguntas, incidencias, comprobaciones y archivos con su evidencia.

**R116.2** [M23] Los agentes pueden aportar datos estructurados, restricciones, conocimiento y propuestas. El motor distingue declaraciones de hechos observados. Una respuesta ordinaria sigue siendo válida.

## Diseño y límites

El identificador de registro combina runId y seq. La clave de tarea combina la ruta de subdiagramas y el nodo. Los registros incluyen schemaVersion, agentId, attempt, kind y summary. El estado y las evidencias proceden de los eventos. Las declaraciones opcionales viajan en declared. Los eventos originales siguen siendo la fuente de verdad y permiten reconstruir registros de ejecuciones antiguas. Véase el [ejemplo de intercambio](../docs/espacio-y-equipos.md).
