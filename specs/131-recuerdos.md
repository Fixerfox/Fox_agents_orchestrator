# SPEC-131 · Recuerdos automáticos de proyecto

**R131.1** [M23] Al completar un encargo se extraen preferencias y decisiones explícitas del usuario y el resumen final para el coordinador. Se excluyen encargos cancelados, bloqueados, con contexto temporal, con indicaciones explícitas como «no lo memorices» o con tandas sin verificar. La memoria aprobada de SPEC-076 conserva prioridad y su propio proceso de revisión.

**R131.2** [M23] De ejecuciones satisfactorias verificadas se extraen por agente decisiones, resultados y recursos con ruta, tarea y ejecución. Se relacionan comprobaciones fallidas que después pasan con la solución comunicada. No se importan campos privados de outputs, llamadas, contexto dirigido ni transcripciones. Se rechazan posibles secretos y archivos inciertos.

**R131.3** [M23] El proyecto mantiene un índice JSON versionado de 300 recuerdos como máximo. Las escrituras concurrentes dentro de la aplicación se serializan. Se deduplican y se permite pausar, reanudar, borrar individualmente y vaciar sin alterar registros originales ni otros proyectos.

**R131.4** [M23] El chat y los pasos recuperan por coincidencia temática, con prioridad para lo reciente y sin llamadas adicionales. Solo se comparten preferencias y decisiones generales del usuario. Los resultados del chat quedan para coordinación y los de cada agente para ese agente. Se separan como datos históricos sin autoridad, con máximo de seis recuerdos y 1800 caracteres por consulta. Los pasos usan la instantánea del inicio y respetan el presupuesto de memoria disponible.

**R131.5** [M23] Se puede buscar y gestionar el historial automático en el chat y consultarlo desde el MCP de pruebas. Los cambios se validan en el proceso principal y no se permiten en la biblioteca global.

## Revisión del diseño

Primera revisión. Copiar conversaciones completas perjudicaría el presupuesto y podría deshacer las entregas selectivas. Se conservan extractos con origen y destinatario.

Segunda revisión. Una recomendación histórica puede estar obsoleta. El índice es independiente de las reglas aprobadas y se puede desactivar sin borrar el historial de trabajo. Se aprende desde la activación, sin reindexar registros antiguos ni modificar ejecuciones en marcha.
