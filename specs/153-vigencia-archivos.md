# SPEC-153 · Vigencia de recursos y resultados

## Contrato y aceptación

**R153.1** [M23] Registrar huellas locales de los recursos entregados y vincularlas a las memorias de su tarea y del cierre. Ante cambios, borrado o ruta insegura excluir la entrega de las consultas y señalarla en el panel.

**R153.2** [M23] No salir del proyecto ni seguir enlaces. Acotar archivos e impedir que una lectura fallida reactive versiones sustituidas. Mantener índices anteriores legibles.

## Revisión y límites

Probar reemplazo de igual longitud, borrado y relectura. Verificar al consultar sin leer ficheros grandes completos.

Límites de lectura. Calcular SHA-256 hasta 512 KiB y comparar tamaño y tiempos de modificación y cambio para recursos mayores. Una entrega conjunta con más de 16 rutas queda fuera de recuperación automática. Las fichas individuales siguen disponibles. Las memorias anteriores sin huellas conservan su tratamiento original.
