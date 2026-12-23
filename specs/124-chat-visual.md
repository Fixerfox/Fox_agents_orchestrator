# SPEC-124 · Agentes y entregas visuales en el chat

**R124.1** [M23] El chat muestra la identidad, especialidad, modelo, permisos y capacidades del agente antes de ejecutar. La tanda conserva una ficha reducida del agente asignado, sin instrucciones privadas. El panel distingue al responsable, los predecesores y los subagentes.

**R124.2** [M23] Cada tarea muestra la actividad observada, intento, tokens y últimas acciones de herramientas, archivos o comprobaciones. No se inventan pasos ni se expone el razonamiento interno del modelo. Las revisiones se distinguen del trabajo del agente.

**R124.3** [M23] La conversación presenta las imágenes de herramientas y archivos visuales de las tandas con su autor, miniatura y vista ampliada. Usa la galería de ejecución y su control de acceso. No se insertan imágenes en base64, rutas arbitrarias del texto ni el historial visual en el prompt o en el diagrama exportado.
