# SPEC-113 · Codex en el escritorio

**R113.1** [M21e] Ajustes permite elegir Codex con sesión local o clave propia, conserva la simulación inicial y los proyectos Claude. Los modelos heredados se resuelven al modelo del motor activo sin reescribir agentes.
**R113.2** [M21e] El SDK de Codex ejecuta agentes y decisiones, incluidos supervisor, verificador, juez, delegado y observador. Respeta las instrucciones, el modelo, la cancelación y comunica uso y errores.
**R113.3** [M21e] El asistente, los borradores y la prueba de conexión usan el motor seleccionado. Las acciones del asistente pasan por los permisos y herramientas de la aplicación.
**R113.4** [M21e] Las operaciones locales de Codex pasan por la política del paso. Se bloquean herramientas sin mediación. No se envían credenciales de otro proveedor.
**R113.5** [M21e] El instalador revisa agentes TOML de Codex con nombre, descripción, instrucciones, modelo, esfuerzo de razonamiento y solo lectura. No activa configuraciones ejecutables del paquete. La ficha permite cambiar y guardar el esfuerzo. El contrato de escritorio rechaza niveles desconocidos. La ejecución conserva el esfuerzo configurado incluso al especializar al agente de forma temporal.
**R113.6** [M21e] En el escritorio empaquetado todos los usos del SDK de Codex ejecutan el binario de plataforma fuera del archivo virtual de Electron. La prueba de arranque comprueba su versión sin iniciar sesión ni enviar consultas.
