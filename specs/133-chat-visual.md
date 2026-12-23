# SPEC-133 · Seguimiento visual e intervención desde el chat

**R133.1** [M23] El chat permite alternar conversación, mapa de equipo, entregas e historial sin perder el hilo. El mapa muestra el árbol del coordinador, agentes y subtareas, sus estados y la actividad más reciente. Al seleccionar un paso se puede recorrer en ambos sentidos la red de dependencias y distinguir revisiones y sustituciones. La selección se mantiene al actualizar.

**R133.2** [M23] Se previsualizan archivos, imágenes, contenido de herramientas y modelos 3D mediante las API y visores aislados existentes. Se indica si una ruta es incierta, no se puede leer o muestra una copia de otra ejecución o el archivo actual. No se envían rutas nativas al renderer.

**R133.3** [M23] Para cada ruta se conservan las versiones de pasos distintos del hilo y se pueden comparar dos en paralelo, con el agente, la tanda y la tarea identificados. Los avisos repetidos del mismo archivo y paso no crean versiones ficticias. La comparación histórica exige copias del paso y no utiliza el archivo vivo como si fuera histórico.

**R133.4** [M23] Durante el trabajo se admiten hasta tres indicaciones de 1.500 caracteres por paso para una única vuelta adicional del agente destinatario, antes de la revisión. El agente recibe su entrega previa y los mensajes, sin cambiar permisos ni responder a preguntas pendientes. Se respetan pausa, cancelación y presupuesto. Se distingue pendiente, incluida en la petición y no enviada. La confirmación de envío se basa en eventos. La intervención no se añade como mensaje general ni como instrucción de un flujo guardado.

**R133.5** [M23] Se valida en el proceso principal el chat activo, la ejecución, la tarea, el texto y su estado. Se rechazan secretos, destinos caducados y pasos cerrados. El MCP de pruebas permite enviar y consultar indicaciones. Las conversaciones antiguas siguen siendo legibles. Al recuperar una sesión interrumpida las indicaciones pendientes quedan sin envío confirmado.

**R133.6** [M23] El historial ordenado por tandas muestra decisiones, indicaciones, resultados, avisos y verificaciones. Permite buscar por tema o responsable y saltar a la tarea.

## Revisiones

Primera revisión. El árbol representa la delegación y las dependencias se recorren por separado, ya que el mismo resultado puede alimentar varias tareas. Se aprovechan las instantáneas y las consultas de estado existentes.

Segunda revisión. Una petición al proveedor ya iniciada no se puede modificar de forma portable. Se agrupan las indicaciones pendientes en un único turno adicional antes de las comprobaciones. Se cierra la recepción al iniciar esa fase y se identifica cada entrega mediante el evento de petición del agente.
