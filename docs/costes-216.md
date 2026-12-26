# Cuánto cuesta coordinar una tanda de especialistas

En los tres encargos con fuentes repartidas se ahorraron 8.795 tokens brutos frente a SPEC-215. De ellos, 8.580 corresponden al coordinador. La calidad y el reparto se conservaron. En el tercer encargo se reutilizó menos caché y aumentó el consumo al descontarla.

## Qué se estaba pagando

La aplicación activaba el protocolo completo de coordinación al detectar cualquier skill. Eso añadía reglas de escritura, recuperación y servicios externos incluso cuando el catálogo solo permitía lectura y carecía de MCP. El perfil nuevo para ese caso pasa de 9.491 a 3.211 caracteres de instrucciones, un 66,2 % menos. Conserva los controles de revisión y las verificaciones del motor. El resto de perfiles mantiene el comportamiento anterior.

El hilo ya evitaba reenviar el objetivo, el catálogo y el contexto estable en el cierre. La entrada reportada al reanudar incluye historial. Se midió qué parte se leyó de caché en vez de contar la solicitud completa como nueva. El desglose de cada decisión está en `chat.coordination.turns`. Las longitudes son unidades UTF-16 de los textos que la aplicación pasa al adaptador, antes de su envoltura. No son tokens.

Una consulta de calibración con «Responde solo OK.» y «OK», el mismo modelo y el adaptador sin herramientas tardó 4,606 s. Reportó 4.945 tokens de entrada, 3.840 de caché y 5 de salida. Quedaron 1.110 tokens de entrada nueva más salida. Es una referencia empírica de toda la ruta de consulta. No se puede atribuir esa cifra exclusivamente al SDK ni descontarla del presupuesto.

## Comparación de la variante 1 con el mismo encargo

Antes de sustituir el protocolo se ejecutó una vez más la variante distribuida 1 con el desglose activo. Esta ejecución y la calibración se excluyeron de las nueve muestras principales.

| Protocolo | Decisión | Caracteres de instrucciones | Caracteres de datos | Entrada | Caché | Salida | Nueva + salida | s |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Anterior | Plan | 9491 | 1783 | 7335 | 3840 | 488 | 3983 | 10,755 |
| Nuevo | Plan | 3211 | 1783 | 6064 | 3840 | 375 | 2599 | 9,337 |
| Anterior | Cierre | 206 | 2367 | 8549 | 7332 | 92 | 1309 | 4,489 |
| Nuevo | Cierre | 206 | 2378 | 7172 | 6061 | 103 | 1214 | 5,249 |

La reducción de entrada en la primera decisión fue de 1.271 tokens con idéntica longitud de datos. En el cierre se ahorraron 1.377 tokens de entrada bruta, pero casi todo ese prefijo ya estaba en caché. Los registros de los especialistas variaron entre ejecuciones.

## Comparación de las dos series

Mismo GPT-6.3 Astra, orden rotado y tres variantes de [SPEC-215](capacidades-215.md). Una muestra por combinación en cada serie, proyectos temporales distintos, mismo criterio de parada y verificador local. Las medianas de cada columna se calculan por separado. El tiempo excluye la configuración de Electron y la evaluación.

| Modo | Versión | Mediana s | Brutos | Caché | Entrada nueva + salida | Llamadas | Tandas | Campos acumulados |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Codex solo | 215 | 4,894 | 5480 | 3840 | 1640 | 1 | 0 | 18/18 |
| Codex solo | 216 | 5,033 | 5477 | 3840 | 1637 | 1 | 0 | 18/18 |
| Chat con documentos | 215 | 5,597 | 7720 | 3840 | 3880 | 1 | 0 | 18/18 |
| Chat con documentos | 216 | 5,606 | 6455 | 3840 | 2615 | 1 | 0 | 18/18 |
| Chat distribuido | 215 | 23,582 | 29736 | 11172 | 18726 | 4 | 1 | 18/18 |
| Chat distribuido | 216 | 20,531 | 26849 | 9901 | 16948 | 4 | 1 | 18/18 |

## Consumo acumulado por responsable

| Responsable | Brutos 215 → 216 | Caché 215 → 216 | Nueva + salida 215 → 216 |
|---|---:|---:|---:|
| Codex solo | 16441 → 16441 | 11520 → 11520 | 4921 → 4921 |
| Chat con documentos | 23193 → 19363 | 11520 → 11520 | 11673 → 7843 |
| Distribuido, coordinador | 49544 → 40964 | 25836 → 22023 | 23708 → 18941 |
| Distribuido, especialistas | 39714 → 39499 | 11520 → 11520 | 28194 → 27979 |
| Distribuido, total | 89258 → 80463 | 37356 → 33543 | 51902 → 46920 |

- El chat con documentos redujo un 16,5 % el bruto y un 32,8 % la entrada nueva más salida. En los tres casos respondió directamente.
- El coordinador del chat distribuido redujo un 17,3 % el bruto y un 20,1 % la entrada nueva más salida. El total del chat distribuido bajó un 9,9 % y un 9,6 % respectivamente.
- En la variante distribuida 3 el bruto bajó de 29.624 a 26.849, pero la caché bajó de 18.852 a 9.901. El consumo al descontarla subió de 10.772 a 16.948. Es una comparación con la caché observada, no una prueba con caché desactivada.

## Calidad y límites

Las nueve respuestas respetaron el formato, los valores y la exclusión de marcas internas. En los tres encargos distribuidos el chat eligió a Planta y Tarifas en una tanda, recibió ambas referencias en outputs, descartó Archivo y reanudó el hilo al cerrar. No hubo herramientas externas, intervenciones, reintentos ni llamadas a supervisor. En cada cierre se leyeron 6.061 tokens de caché. Los tres planes usaron 6.064 tokens de entrada, con lecturas de caché de 3.840, 0 y 0.

Con todos los datos disponibles, Codex solo sigue siendo la alternativa de menor consumo. Conviene mantener la reanudación, que en estos casos reutilizó la mayor parte del prefijo, y conservar la delegación cuando desbloquea información. Tres variantes sintéticas no permiten garantizar tiempos ni generalizar a otros proyectos, perfiles con escritura o servidores MCP.

## Reproducción

Con el escritorio compilado mediante `npm run build:desktop` y la sesión de Codex disponible, ejecutar `node scripts/codex-baseline.mjs --live gpt-6.3-astra` y `node scripts/distributed.mjs out/nueva-serie`. Usar un directorio nuevo. Estos pasos consumen tokens. El control adicional se realizó con el protocolo de SPEC-215 e instrumentación de SPEC-216 antes de cambiar las instrucciones.

[Datos anteriores](mediciones-215.json) · [Nueva serie, calibración y control](mediciones-216.json) · [Especificación](../specs/216-costes-de-coordinacion.md)
