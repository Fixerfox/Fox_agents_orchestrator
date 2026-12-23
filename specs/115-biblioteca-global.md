# SPEC-115 · Biblioteca y versiones

**R115.1** [M23] Los agentes, skills, contextos, plantillas y diagramas globales están disponibles por referencia. Las fichas locales prevalecen por identificador. Editar en un proyecto crea una variante local y no modifica la global. Los MCP mantienen sus ámbitos.

**R115.2** [M23] Se puede publicar una versión de la biblioteca y fijarla por proyecto o volver al estado vigente. Una ejecución conserva su instantánea. Los roles del proyecto pueden sustituir a un agente global en los pasos.

**R115.3** [M23] El usuario puede copiar recursos entre ámbitos. Antes de promover un diagrama o agente se comprueban las dependencias y se evitan sobrescrituras silenciosas y secretos.

## Diseño y límites

La biblioteca editable pertenece a la aplicación. La versión 0 sigue la biblioteca actual y cada publicación crea una copia numerada. La búsqueda comienza en el proyecto y continúa en la versión elegida. Una asignación de rol conserva el identificador usado por el diagrama y sustituye la ficha al preparar la ejecución. El contexto del proyecto se añade al preparar las instrucciones, sin guardarlo en el agente compartido.
