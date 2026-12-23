# SPEC-114 · Espacio global y proyectos

**R114.1** [M23] La pantalla de inicio permite abrir la biblioteca de la aplicación sin elegir repositorio. Se crean y abren proyectos mediante el selector del sistema y se cambia entre ellos por identificador. El proceso principal conserva las rutas.

**R114.2** [M23] Cambiar de proyecto conserva ejecuciones y colas en segundo plano, sin mezclar eventos, memoria ni asistentes. El panel muestra los proyectos activos y el total cuenta para el cierre. Cerrar explícitamente conserva la cancelación de R28.7. Sustituye la exclusividad de R19.5.

**R114.3** [M23] Un contexto base editable del proyecto se aplica a sus agentes y al planificador. La biblioteca global no es una carpeta de ejecución.

## Diseño y límites

El proceso principal mantiene una sesión por raíz de proyecto. El identificador se calcula a partir de la carpeta y la interfaz solo recibe el nombre y el identificador de sesión. Cada sesión conserva su servicio de ejecución y su almacén. Al cambiar, la interfaz deja de recibir los eventos de la anterior y vuelve a consultar el estado de la seleccionada. Cambiar cierra las terminales y los turnos del asistente de edición. La conversación de orquestación sigue en el proceso principal.
