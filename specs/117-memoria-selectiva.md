# SPEC-117 · Memoria selectiva

**R117.1** [M23] Cada tarea hereda los resultados relevantes de sus antecesores, deduplicados y acotados, sin transcripciones completas ni resultados de ramas independientes en curso. Los datos se tratan como tales y se ocultan secretos.

**R117.2** [M23] Se distinguen biblioteca global, contexto y memoria de proyecto, conversación, ejecución e intento. Los registros completos se consultan por ejecución. Las decisiones permanentes siguen el proceso de revisión del proyecto.

## Diseño y límites

El chat calcula el cierre transitivo de las dependencias, incluido el padre. Deduplica por identificador de registro, da prioridad a los más recientes y omite instrucciones, llamadas de herramientas y uso de tokens. Se reservan hasta 8.000 caracteres para los registros de una tarea y 16.000 para el coordinador. En un flujo normal se aplica la visibilidad de la memoria de ejecución y su presupuesto.
