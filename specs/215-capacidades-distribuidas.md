# SPEC-215 · Prueba de capacidades distribuidas en chat

**R215.1** [M23] Comparar tres variantes sintéticas de planificación de fabricación con las mismas fuentes y modelo por variante. Alternar el orden de Codex solo con fuentes, chat con fuentes y chat con fuentes repartidas en skills. Catálogo idéntico en ambos chats, dos especialistas pertinentes y un distractor. Perfil y proyecto temporales independientes. No indicar el reparto en el encargo ni añadir heurísticas de dominio al producto.

**R215.2** [M23] Fijar antes de medir un verificador determinista que derive la respuesta de los datos, compruebe por separado la selección óptima, cantidades, coste, capacidad y referencias de origen, formato y ausencia de marcas internas. Conservar fallos y respuestas incompletas sin premiar un cierre vacío. Una referencia correcta no demuestra por sí sola el uso de una skill.

**R215.3** [M23] Auditar separadamente en chat las asignaciones, carga obligatoria de skills por nodo, registros que devuelven referencias, dependencias, herramientas y señales de exposición de marcas internas. Distinguir entrega de uso efectivo. No persistir prompts privados ni eventos crudos en el informe. Evaluar la selección sin obligar a delegar ni forzar una revisión.

**R215.4** [M23] Comprobar identidad de las entradas públicas y las fuentes con hashes, modelo, presencia de todas las muestras y consumo coherente. Registrar tiempos, llamadas observables, tandas, decisiones, tokens brutos, caché y tokens nuevos con salida. Separar coordinación de especialistas. No interpretar la resta de la caché como ejecución en frío. Documentar la variación y el alcance del ensayo.

## Validación

Vitest, trazabilidad y nueve ejecuciones reales con el escritorio y el adaptador Codex del proyecto. Las tres variantes cambian los datos, no son repeticiones idénticas. Las fuentes y valores son ficticios.
