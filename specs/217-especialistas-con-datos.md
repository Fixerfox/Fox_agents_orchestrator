# SPEC-217 · Especialistas con datos completos en chat

**R217.1** [M23] Extender R203.1 a tareas Codex de solo lectura con skills cuando el coordinador pida contextOnly de forma inequívoca. Exigir que cada skill esté asignada, sea obligatoria y esté incluida íntegra en el intento. Comprobar que la carpeta resuelta solo contiene SKILL.md. Conservar perfil normal ante adjuntos, metadatos desconocidos, skills opcionales o demasiado grandes, archivos de entrada, memoria de proyecto bajo demanda, contexto no textual, recursos MCP, petición de lectura, supervisión previa, reintento o verificación. Mantener el comportamiento de diagramas y otros motores.

**R217.2** [M23] En el perfil reducido con skills omitir el listado del proyecto, las rutas de carpeta sin acceso y las herramientas de archivos. Mantener AskUserQuestion, instrucciones y datos del agente, contratos, notas, incidencias, reservas y Ponytail. No sustituir evidencia por afirmaciones. Si la skill necesita datos externos no entregados, indicar el límite. Registrar la aplicación efectiva del perfil en knowledge.used y distinguirla de la petición del planificador en la traza de SPEC-215. No publicar el contenido privado.

## Validación

Probar selección, carga, degradación al perfil normal, permisos y entrega. Repetir las nueve muestras de SPEC-215 contra SPEC-216, con el mismo modelo, fuentes y controles. Medir bruto, lectura de caché, entrada nueva más salida, tiempos, llamadas y calidad sin inferir un rendimiento universal.
