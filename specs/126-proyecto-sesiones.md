# SPEC-126 · Proyecto activo e historial del chat

**R126.1** [M23] El proyecto activo se identifica siempre por nombre y ubicación legible en la interfaz del diseñador y de ejecución. La biblioteca global se distingue de un proyecto. Antes de ejecutar un diagrama queda visible en qué proyecto se lanzará. En el chat se identifica el proyecto activo y se distinguen proyectos homónimos mediante ubicación. La interfaz solo recibe etiquetas de ubicación para mostrar, sin usarlas como identificadores ni para acceder al disco.

**R126.2** [M23] Cada proyecto permite consultar sus chats guardados, ordenados por actividad, con título, fecha, estado e identificador. Se puede seleccionar una sesión anterior, retomarla y crear otra sin borrar las anteriores. Al reabrir el proyecto se restaura la última sesión seleccionada. No se pierde una ejecución por cambiar de conversación. Si en ese proyecto hay trabajo en curso, se informa y se impide cambiar de sesión hasta detenerlo o terminarlo.

**R126.3** [M23] Las operaciones de historial de IPC y MCP se limitan al proyecto activo. Se rechazan identificadores inválidos, ajenos o inexistentes. Nunca se inicia trabajo al seleccionar un chat guardado. Las sesiones interrumpidas se muestran detenidas. El listado no incluye transcripciones ni contexto.

**R126.4** [M23] Desde el interior de la aplicación se puede volver al selector principal de proyectos con un acceso visible. Abrirlo y volver sin cambiar de proyecto conserva el editor y las ejecuciones en marcha. Al cambiar se protege el trabajo sin guardar.

**R126.5** [M23] La barra lateral izquierda incluye Chat como acceso directo a la misma conversación del proyecto, diferenciado del asistente del editor.
