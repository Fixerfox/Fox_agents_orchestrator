# SPEC-132 · Delegación adaptativa en el chat

**R132.1** [M23] El coordinador resuelve las consultas que puede contestar con información disponible, pide aclaraciones y delega el trabajo que requiere especialistas o herramientas. Las respuestas directas no crean ejecuciones. Agrupa tareas independientes hasta el límite de paralelismo, respeta las dependencias y propone especialistas temporales con aprobación obligatoria. Explica las decisiones en lenguaje breve.

**R132.2** [M23] Cada tarea puede declarar dificultad sencilla, normal o compleja y una justificación. Se pueden asignar modelos para tareas sencillas y complejas en el equipo. Si no hay asignación, se permite elegir entre los modelos ya configurados del equipo permitido del mismo motor para tareas sencillas o complejas. Se conserva la ficha de origen y se aplica el modelo efectivo al nodo, también al guardar el flujo. Se rechazan modelos desconocidos, ajenos o incompatibles.

**R132.3** [M23] Una segunda opinión identifica una entrega satisfactoria anterior y un especialista distinto de solo lectura. Recibe la selección explícita o el resultado directo, sin arrastrar antecesores adicionales. La revisión no sustituye al supervisor. El coordinador recibe los hallazgos y debe explicar las discrepancias o pedir aclaraciones.

**R132.4** [M23] Si una tanda falla o no supera la verificación, el coordinador puede cambiar de estrategia una vez por encargo dentro de las tandas y tokens disponibles. Se comunica el fallo sin pasar entregas rechazadas como entradas válidas. Las sustituciones identifican el paso, explican el cambio, conservan el MCP exigido y no pueden ampliar permisos ni repetir el mismo intento. Los posibles efectos externos y los cambios de destinatario con entregas requieren aprobación. No se recuperan cancelaciones ni interrupciones. No se puede presentar el fallo como éxito ni guardar un flujo que repita la tanda fallida.

**R132.6** [M23] Si el proveedor rechaza de forma explícita un modelo alternativo por incompatibilidad o falta de acceso, la planificación recibe el diagnóstico saneado. El modelo rechazado se descarta para el resto del encargo. Se vuelve al modelo configurado del agente si es distinto y está disponible. Se mantiene el límite de recuperación y se deja constancia del cambio.

**R132.5** [M23] La interfaz y el MCP de pruebas muestran la dificultad, el motivo, el modelo efectivo y los vínculos a los pasos revisados o sustituidos. El IPC valida las opciones nuevas y admite conversaciones anteriores.

## Revisiones

Primera revisión. Una decisión adicional del modelo en cada paso duplicaría la planificación. El coordinador elige en su consulta ordinaria y el motor valida el plan.

Segunda revisión. Una repetición de una acción externa puede duplicar sus efectos. Se limita la recuperación, se exige confirmación cuando corresponde y se mantiene el historial de intentos y verificaciones.
