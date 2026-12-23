# SPEC-120 · Equipo en vivo y reutilización

**R120.1** [M23] El usuario ve el plan por tandas, las relaciones y los estados. Puede inspeccionar resultados, registros y consumo y abrir cada ejecución en el visor habitual.

**R120.2** [M23] Se puede guardar el trabajo realizado como un diagrama local o global reutilizable con posiciones y aristas válidas, sin incluir respuestas, historial ni secretos. La promoción global requiere dependencias disponibles.

## Diseño y límites

El panel agrupa por tanda, muestra el identificador del responsable, las dependencias, los registros propios y los heredados. La exportación ordena las tandas de izquierda a derecha. Conecta todos los pasos de tandas consecutivas para respetar el punto de sincronización. Solo incluye tandas con ejecución y usa las instrucciones originales de cada tarea. Los registros heredados se añaden exclusivamente en tiempo de ejecución.
