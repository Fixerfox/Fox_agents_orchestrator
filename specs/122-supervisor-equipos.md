# SPEC-122 · Mensajes del supervisor en diagramas y chat

**R122.1** [M23] Cada resultado de agente incorpora supervisor con estado de revisión, mensajes, decisiones, avisos y evidencia registrada por el motor. Se conserva la secuencia del evento y se distingue la confirmación de los avisos. Nunca se acepta una revisión declarada por el propio agente. Se separan ejecuciones, rutas, iteraciones e intentos. Una nota vacía sin revisión no significa aprobación.

**R122.2** [M23] En diagramas y chat, los sucesores reciben las revisiones de sus antecesores visibles aunque respondan en texto normal. El contexto acotado conserva el estado y prioriza los avisos frente a texto largo. En diagramas, una revisión normal sin alertas ni declaraciones mantiene el resumen de R60.22. El registro estructurado adicional omite el texto libre del agente. Se evita repetir la nota como registro independiente en el contexto. Los mensajes se tratan como datos, sin secretos.

**R122.3** [M23] En chat se verifica el alcance de la tanda. El coordinador conserva el objetivo completo y recibe las revisiones de tareas y el resultado de la verificación de cada tanda, incluidas las acciones para la persona. Un incumplimiento explícito no permite declarar el objetivo cumplido. Una tanda fallida mantiene su motivo. La simulación no acredita una revisión con IA.

**R122.4** [M23] El chat muestra por tarea la revisión, avisos y evidencia, con sus estados, y por tanda la verificación final. Los registros MCP exponen la misma información de tarea y el resumen del equipo distingue la verificación de la tanda.

La prueba opcional con Codex usa una tarea sintética de respuesta conocida y un perfil aislado. Requiere una sesión activa y consume tokens. La prueba estándar sigue siendo simulada.

**R122.5** [M23] Se contrasta un caso con dos especialidades independientes, una síntesis dependiente y un agente irrelevante. Se verifica el conjunto de participantes, las dependencias, las dos entregas parciales y el valor final en chat y en un flujo explícito. La prueba real se activa con --complex.

**R122.6** [M23] Si falla la consulta de verificación final, se reintenta una vez como la revisión de paso. Una cancelación o un tiempo agotado interrumpe los intentos. Si sigue fallando, se conserva la política de avisar o fallar y la falta de verificación se comunica al coordinador.
