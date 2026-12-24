# SPEC-147 · Recuperación del equipo

## Contrato y aceptación

**R147.1** [M23] Al continuar un hilo bloqueado o cancelado se identifica la última tanda verificada del encargo y se comunican objetivo original y tareas recuperables al coordinador.

**R147.2** [M23] Los efectos posteriores se señalan como pendientes de inspección. No se repiten escrituras automáticamente ni se presentan resultados incompletos como verificados.

## Revisión y límites

Sin punto válido se indica el comienzo del encargo. No arrastrar la recuperación a un hilo nuevo.

## Protocolo

Al abrir un nuevo encargo en el mismo hilo, localizar la última tanda completada con veredicto positivo, sin revisión humana pendiente y con resultado para cada tarea. Registrar su índice desde cero o null, objetivo, tareas y hasta ocho efectos por inspeccionar. Mostrarlo por team_status. Las tareas pendientes se vuelven a planificar bajo los permisos actuales. El punto no restaura el sistema de archivos ni relanza procesos.

Una tanda interrumpida, sin verificar o pendiente de revisión humana queda excluida como origen de dependencias en encargos posteriores del mismo hilo, incluso en propuestas que inventen una dependencia por identificador. Se conservan sus registros para inspección.
