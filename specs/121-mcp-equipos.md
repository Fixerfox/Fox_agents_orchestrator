# SPEC-121 · Pruebas MCP de proyectos y equipos

**R121.1** [M23] El servidor de desarrollo ofrece herramientas para consultar los proyectos y recursos, abrir la biblioteca, cambiar por identificador, publicar versiones, configurar el proyecto y copiar recursos. Usa las validaciones del IPC. Al cambiar de ámbito se recarga la interfaz y se evita perder un diagrama pendiente de guardado.

**R121.2** [M23] Desde MCP se puede iniciar el equipo con agentes y límites explícitos, consultar estado y preguntas, responder, aprobar, pausar, reanudar, cancelar y guardar un flujo. La espera se detiene si requiere intervención, cambia el chat, termina o vence el plazo. Devuelve un resumen sin el historial completo de registros.

**R121.3** [M23] La consulta de registros por ejecución se pagina, admite filtrar por tarea y conserva la procedencia. El servidor rechaza acciones ajenas al control de equipo y parámetros desconocidos.

**R121.4** [M23] La prueba de integración puede arrancar una instancia Electron con un perfil temporal propio y autenticarse por HTTP local sin mostrar el token. Usa el motor simulado. El servidor espera la primera señal de interfaz lista antes de escuchar. El puente permanece montado al pasar de Inicio al proyecto. La opción de perfil solo afecta al modo de pruebas de desarrollo.

**R121.5** [M23] La interfaz deja de sondear cuando no hay conversación activa y evita peticiones de actualización simultáneas. En flujos convencionales la proyección de memoria solo necesita solicitudes y resultados visibles para heredar declaraciones.
