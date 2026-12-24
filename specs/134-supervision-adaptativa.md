# SPEC-134 · Supervisión adaptativa y continuidad de Codex

**R134.1** [M23] Las expresiones aritméticas completas de dos enteros seguros con resultado entero exacto se resuelven localmente en encargos nuevos. No se interpreta código, texto libre ni peticiones de delegación. Las operaciones ambiguas, fuera de rango o no exactas siguen el recorrido habitual.

**R134.2** [M23] En una tanda de chat de una sola tarea de lectura se conserva la revisión del paso. Solo se puede reutilizar un dictamen positivo limpio si una comprobación independiente coteja todos los campos de salida con una lectura MCP de consulta o valida el producto de un dato recibido por un precio unitario inequívoco del encargo. Se explica la verificación en el evento final. Sin evidencia, ante cualquier discrepancia, operación compleja, archivos, intervención, error o alerta se conserva la verificación adicional. Los diagramas mantienen sus controles. Esta excepción actualiza R129.2.

**R134.3** [M23] Codex puede reanudar el hilo del mismo paso según la política de R109. Se emite la sesión real, se descuenta el acumulado anterior una sola vez y se recupera el encargo completo si no se puede continuar antes de actuar. No se comparten hilos entre especialistas, proyectos o revisores independientes. Actualiza R129.4.

**R134.4** [M23] En encargos de solo lectura y sin trabajo sobre archivos se admite un perfil breve de herramientas en Codex. Mantiene el contrato del agente, autorizaciones, contexto y skills. No sustituye el perfil de programación de quien escribe. Actualiza R129.5.

## Revisión
Se descarta compartir la conversación completa entre agentes porque rompería la selección de campos. Una segunda revisión descarta clasificar por longitud o por precio del modelo. El ahorro requiere evidencia de la operación y la supervisión del paso sigue activa.
