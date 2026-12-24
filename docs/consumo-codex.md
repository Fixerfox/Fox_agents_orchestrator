# Cuánto consume un encargo de Codex

En el chat, pulsa el contador de tokens del encargo para ver cuánto corresponde a coordinación, agentes, supervisor y otras consultas. La caché leída forma parte de la entrada. El total suma entrada y salida. Un encargo antiguo sin desglose conserva su total.

## Por qué dos agentes aparecían como 195.000 tokens

Al repetir el caso de inventario sobre `261642e`, el contador marcó 195.253. Hubo diez llamadas al modelo. El coordinador decidió tres veces, los dos especialistas usaron tres turnos en total porque uno consultó el inventario por MCP y el supervisor hizo dos revisiones de paso y dos verificaciones de tanda.

En esta versión del SDK y de la CLI (0.180.0), al reanudar el hilo después de la herramienta, el contador ya incluía el primer turno. Sumar ambos informes repetía 17.585 tokens de entrada y 28 de salida. El total de referencia corregido fue **177.640**. El adaptador conserva el último acumulado disponible de cada consulta. Cada consulta abre su propio hilo.

Se comprobó por separado con tres respuestas idénticas en un hilo. Las entradas acumuladas fueron 10.173, 20.370 y 30.591. Las entradas individuales fueron 10.173, 10.197 y 10.221. Las salidas acumuladas fueron 5, 10 y 15. Conviene repetir esta comprobación al actualizar el SDK o la CLI.

El resto del ahorro procede sobre todo del contexto que se enviaba en cada llamada. Al pedir solamente el producto de 37 por 7 se midieron 16.272 tokens de entrada con la configuración anterior, 10.173 sin el catálogo automático de skills locales y 6.764 con el perfil breve de análisis. Las tres respuestas fueron 259. El ahorro depende del entorno y de las skills instaladas.

El adaptador usa [opciones de configuración de Codex](https://developers.openai.com/codex/config-reference/) por proceso. Desactiva la inclusión automática de skills locales mediante `skills.include_instructions`. La aplicación sigue entregando las skills asignadas explícitamente. Solo las decisiones de un turno con instrucciones propias y sin herramientas usan un `model_instructions_file` temporal con instrucciones estáticas. Las tareas con herramientas conservan el perfil de programación. No se modifica la configuración personal.

## Comparación con Codex real

Pruebas del 23 de diciembre de 2026 en Windows con proyectos temporales y datos sintéticos. Se comparó la misma tarea, configuración de modelo y esfuerzo, permisos y supervisión en ambas versiones. Las cifras de referencia ya descuentan los turnos duplicados. Hay una ejecución emparejada por escenario. La caché y las respuestas varían entre ejecuciones.

| Escenario | Llamadas por versión | Antes | Después | Reducción | Supervisor antes → después |
|---|---:|---:|---:|---:|---:|
| Inventario por MCP y facturación en chat | 10 | 177.640 | 92.766 | 47,8 % | 69.859 → 31.755 |
| Índice de combate en chat | 11 | 195.574 | 101.396 | 48,2 % | 88.466 → 40.872 |
| Mismo índice en diagrama | 7 | 124.244 | 68.053 | 45,2 % | 70.950 → 33.004 |
| Pedido y auditoría en chat | 15 | 273.993 | 145.359 | 46,9 % | 126.329 → 59.673 |

| Escenario | Entrada antes → después | Caché leída antes → después | Salida antes → después | Entrada sin lectura de caché más salida |
|---|---:|---:|---:|---:|
| Inventario | 176.720 → 91.846 | 97.070 → 50.915 | 920 → 920 | 80.570 → 41.851 |
| Combate en chat | 194.311 → 100.056 | 104.832 → 52.608 | 1.263 → 1.340 | 90.742 → 48.788 |
| Combate en diagrama | 123.501 → 67.225 | 71.168 → 31.744 | 743 → 828 | 53.076 → 36.309 |
| Pedido | 271.167 → 142.419 | 182.912 → 80.384 | 2.826 → 2.940 | 91.081 → 64.975 |

Los tokens de caché pueden tener una tarifa distinta. Estas medidas por sí solas no indican el importe facturado. En inventario, coordinación pasó de 54.743 a 26.294, especialistas de 53.038 a 34.717 y supervisión de 69.859 a 31.755. Las cuatro intervenciones del supervisor se conservaron.

## Resultados y límites

- **Inventario.** Consulta usó su MCP. Facturación recibió solo las 37 unidades del resultado de Consulta. Se comprobó en la petición real que no llegaba el lote aleatorio. El importe fue 259 € en ambas versiones. El coordinador ahora ve los nombres de los campos entregados tras completar la tarea.
- **Combate.** Arsenal y Fortaleza trabajaron en paralelo. Balance recibió ambas entregas y obtuvo 442 a partir de 90 y 86. Sonido quedó fuera. Se mantuvieron las tres revisiones y las verificaciones finales de ambas modalidades. Los cálculos se contrastaron fuera del modelo. El supervisor solo puede validar las fuentes privadas que estén en sus evidencias.
- **Pedido.** Se eligieron cuatro de cinco agentes en tres tandas. Almacén y Tarifas trabajaron en paralelo. Cálculo y Auditoría recibieron los campos anteriores. Una referencia independiente comprobó 49 unidades enviables, 4 pendientes, 67.375 céntimos brutos, 4.300 de descuento tras el tope, 13.246 de impuesto tras el redondeo, 895 de porte, 77.216 de total y 64.716 tras el anticipo. Las cuatro revisiones y las tres verificaciones pasaron en ambas versiones.
- **Facturas de control.** Se inyectaron dos entregas fijas y se usó Codex real para supervisarlas. En una prueba intermedia el verificador rechazó una factura correcta porque carecía de la fila y de las columnas. Ahora recibe una muestra acotada y saneada del cambio final, separada de los registros de entrega. En las dos repeticiones finales aceptó 259 € y rechazó 252 € con gravedad alta. La confirmación leyó el archivo y localizó el error en `factura.csv:2`. Las dos revisiones de paso sumaron 35.154 tokens de entrada antes y 16.162 y 16.138 en las dos repeticiones posteriores. Esta última comparación excluye la confirmación con herramientas y la verificación final.

En los primeros ensayos del pedido sin un contrato de campos explícito, una ejecución tradujo claves y otra seguía en curso al finalizar la espera. Se excluyeron de la comparación y se repitieron ambas versiones indicando los mismos nombres de campo, sin revelar las cifras esperadas. La prueba mide el cumplimiento de ese contrato. No garantiza que toda petición libre se resuelva a la primera.

## Repetir las pruebas

Desde la raíz, `npm run test:studio` usa el motor simulado. Los siguientes comandos necesitan escritorio, sesión local de Codex y consumen tokens. Las pruebas del chat abren Electron en un perfil temporal. La última ejecuta el supervisor por separado.

```sh
npm run build:desktop
node scripts/test-studio-mcp.mjs --inventory
node scripts/test-studio-mcp.mjs --complex --contexts
node scripts/test-studio-mcp.mjs --order
node scripts/test-supervisor-codex.mjs --real
```

Para comparar versiones, usa el mismo guion de prueba en ambas compilaciones y guarda los resultados de cada ejecución por separado. El desglose de la referencia se obtuvo observando los contadores numéricos de cada turno del SDK en una copia de prueba de la compilación anterior. Esa instrumentación no forma parte del ejecutable.

## Segunda comparación con supervisión adaptativa (SPEC-134)

El 24 de diciembre se repitió `node scripts/test-studio-mcp.mjs --inventory` en Windows con Codex y la misma tarifa de 7 euros. El servidor genera un identificador de lote distinto en cada prueba.

| Ejecución | Coordinación | Agentes | Supervisor | Total | Lectura de caché | Total sin lectura de caché |
|---|---:|---:|---:|---:|---:|---:|
| Referencia 03728c0 | 27.517 | 34.731 | 31.808 | 94.056 | 38.628 | 55.428 |
| Primera iteración | 27.544 | 24.593 | 24.483 | 76.620 | 27.282 | 49.338 |
| Segunda iteración | 22.072 | 19.078 | 13.405 | 54.555 | 6.263 | 48.292 |

La reducción frente a la referencia de ese día fue del 42,0 % bruto y del 12,9 % si se excluye la caché leída. Una muestra por versión no permite estimar el ahorro en dinero. En todos los casos Consulta conservó el lote, Facturación recibió solo 37 unidades y devolvió 259 €. Ambos pasos fueron revisados y ambas tandas cumplieron sin alertas.

La primera versión cotejó la respuesta MCP completa con los campos entregados. La segunda admite también la dependencia de la que procede la única cantidad para la multiplicación. El evento de verificación describe la prueba. Si faltan campos, hay errores, intervenciones, archivos o varias tareas se conserva la verificación adicional. Sigue siendo necesaria la revisión del paso, ya que el cotejo de datos no demuestra por sí solo que se haya cumplido el encargo.

El adaptador evita exponer herramientas nativas ajenas al protocolo de la aplicación. Usa un perfil breve de consulta para agentes de solo lectura cuando el encargo excluye los archivos. El hilo puede continuar al corregir un mismo paso según SPEC-109. La aplicación descuenta el uso acumulado anterior de ese hilo. El caso de inventario no comparte conversaciones entre especialistas ni atribuye a esa reutilización el ahorro medido. Las expresiones sencillas como `37 × 7` en un chat nuevo se calculan localmente sin modelo.

En una prueba independiente con el SDK, el primer turno devolvió 259 con 4.812 tokens de entrada y 5 de salida. Al reanudar por identificador y pedir sumar uno sin repetir los operandos devolvió 260. El acumulado fue 9.648 de entrada y 10 de salida, de modo que la segunda intervención añadió 4.836 de entrada (4.809 leídos de caché) y 5 de salida.

## Presupuesto durante una tarea con herramientas

En una prueba con un proyecto grande, la interfaz mostraba solo la planificación mientras el hilo de trabajo ya había superado el presupuesto. Ahora cada turno de Codex informa del incremento antes de ejecutar la siguiente herramienta. La cifra del chat incluye la caché. El límite se comprueba al recibir el uso del proveedor, por lo que la última respuesta puede sobrepasarlo. La cancelación posterior impide ejecutar la herramienta solicitada en esa respuesta.

Read permite buscar un literal con `find`, paginar con `offset` y `limit` y agrupar hasta doce lecturas con `files`. Cada ruta pasa por el control de permisos. Glob admite búsqueda por nombre y paginación. Acotar la salida de una herramienta reduce el contexto que el agente volverá a leer. Agrupar llamadas por sí solo no garantiza un coste menor si se pide más documentación por turno. En el proyecto grande, con límite de 550.000 tokens, tanto la ejecución paginada como la agrupada se quedaron en la fase de investigación. El supervisor no dio por verificado el objetivo.

Al repetir el inventario con la medición incremental se registraron 60.109 tokens, 10.153 de caché, con el mismo total de 259 €. Se conservó una verificación de IA adicional porque el registro declaró también la moneda. La última revisión del validador comprueba explícitamente el campo moneda contra la tarifa en euros. Se probó esa variante con EUR y con USD mediante tests locales. No se presupone que todas las ejecuciones vayan a ahorrar lo mismo.
