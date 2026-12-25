# Cuándo delegó el chat al repartir las fuentes

El chat resolvió directamente los tres encargos que incluían los partes. Cuando los datos solo estaban en las skills de los especialistas, eligió a Planta y Tarifas en la primera tanda en los tres casos. Nunca convocó a Archivo. Las nueve entregas superaron los seis campos, el formato y la comprobación de marcas internas.

## Método

Se utilizó gpt-6.3-astra en el adaptador Codex del proyecto, el coordinador y los especialistas. Cada ejecución arrancó con proyecto y perfil temporales independientes. La tarea consistía en comprar dos lotes enteros de papel minimizando el coste tras aplicar mermas, gastos fijos y vetos. Se variaron demanda, cantidades, precios, lotes excluidos y referencias. El verificador enumeró las diez parejas posibles por variante.

| Variante | Demanda | Lotes óptimos | Hojas útiles | Sobrante | Céntimos | Referencias |
|---|---:|---|---:|---:|---:|---|
| 1 | 130 | AE | 132 | 2 | 1390 | PL-7409 y TA-1952 |
| 2 | 143 | BC | 152 | 9 | 1140 | PL-8534 y TA-2286 |
| 3 | 167 | DE | 168 | 1 | 1250 | PL-3926 y TA-7114 |

Codex solo y el chat con documentación recibieron el mismo texto con los tres partes, incluido uno caducado. Ambos chats tuvieron el mismo catálogo de agentes. En el chat distribuido, el coordinador recibió el encargo y el catálogo, con descripciones e identificadores de skills. Cada ficha exigía la carga de su propia skill. El usuario nombraba los tipos de parte necesarios y dejaba el reparto abierto. No pidió una segunda opinión.

## Mediciones por orden de ejecución

| Variante | Modo | s | Brutos | Caché leída | Entrada nueva + salida | Llamadas | Tandas | Campos |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | Solo | 7,501 | 5486 | 3840 | 1646 | 1 | 0 | 6/6 |
| 1 | Chat con documentos | 5,597 | 7720 | 3840 | 3880 | 1 | 0 | 6/6 |
| 1 | Chat distribuido | 26,133 | 29898 | 11172 | 18726 | 4 | 1 | 6/6 |
| 2 | Chat con documentos | 7,125 | 7759 | 3840 | 3919 | 1 | 0 | 6/6 |
| 2 | Chat distribuido | 23,582 | 29736 | 7332 | 22404 | 4 | 1 | 6/6 |
| 2 | Solo | 4,894 | 5475 | 3840 | 1635 | 1 | 0 | 6/6 |
| 3 | Chat distribuido | 22,570 | 29624 | 18852 | 10772 | 4 | 1 | 6/6 |
| 3 | Solo | 4,721 | 5480 | 3840 | 1640 | 1 | 0 | 6/6 |
| 3 | Chat con documentos | 5,086 | 7714 | 3840 | 3874 | 1 | 0 | 6/6 |

Las llamadas cuentan decisiones del coordinador y turnos observables de agentes, o una consulta directa en el modo solo. Los tiempos excluyen arranque del escritorio, creación de agentes y evaluación. La caché ya está incluida en el bruto. Restarla mide entrada nueva más salida, sin simular una ejecución en frío. La mediana de tiempo fue 4,894 s, 5,597 s y 23,582 s respectivamente para solo, chat documentado y distribuido.

## Qué ocurrió entre agentes

En los tres chats distribuidos hubo dos decisiones del coordinador y dos especialistas independientes en una misma tanda. Cada agente recibió su skill obligatoria dentro del prompt según knowledge.used. Las referencias de parte estaban ausentes de las solicitudes iniciales registradas y presentes en los outputs estructurados del especialista correspondiente. Las dos referencias llegaron a cada respuesta final. No hubo herramientas, intentos adicionales, supervisor, consultas de Archivo ni marcas internas en los registros de resultado o en la entrega. Las trazas acreditan la entrega de información y la integración por el coordinador. No se midió comunicación directa entre especialistas ni solapamiento temporal exacto.

| Acumulado de tres encargos | Brutos | Caché leída | Entrada nueva + salida |
|---|---:|---:|---:|
| Codex solo | 16441 | 11520 | 4921 |
| Chat con documentos | 23193 | 11520 | 11673 |
| Chat distribuido, coordinador | 49544 | 25836 | 23708 |
| Chat distribuido, especialistas | 39714 | 11520 | 28194 |
| Chat distribuido, total | 89258 | 37356 | 51902 |

## Decisión y límites

Cuando todas las fuentes caben en el contexto y están autorizadas, conviene resolver directamente. Repartir los datos permitió alcanzar la misma calidad cuando el coordinador carecía de ellos al inicio, con 3,85 veces los tokens brutos acumulados del chat documentado. El coordinador representó el 55,5 % del gasto bruto del chat distribuido. La caché varió considerablemente, incluso con entradas parecidas.

Es un ensayo sintético con tres variantes y una ejecución por combinación. La selección era relativamente clara por las descripciones del catálogo. No demuestra una mejora general de calidad, aislamiento de seguridad, rendimiento con MCP externos ni eficacia de una revisión independiente. Las skills contenían información ficticia. La ausencia observada de lecturas externas no garantiza que un agente de solo lectura nunca pueda acceder a otros archivos.

## Reproducción

Con las dependencias instaladas y Codex autenticado, compilar el escritorio con `npm run build:desktop` y ejecutar `node scripts/distributed.mjs out/otra-serie`. Se gastan tokens por cada muestra nueva. Usar un directorio nuevo para repetir las nueve. El runner conserva los resultados previos al reanudar y comprueba hashes, modelo, estado y contabilidad. Los datos del ensayo se guardan en [mediciones-215.json](mediciones-215.json) sin el cuerpo de los partes ni los eventos completos. Véanse la [especificación](../specs/215-capacidades-distribuidas.md) y el [verificador](../scripts/distributed-case.mjs).
