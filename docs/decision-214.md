# Cuándo aporta valor una segunda opinión · SPEC-214

El diagnóstico de incidencia OPS-015 exige delegar si hay especialistas disponibles. Se repitió tres veces por modo con gpt-6.3-astra, alternando el orden, con el mismo texto que en SPEC-213, sin herramientas y con los mismos nombres de campo. Se utilizó el verificador de WorkflowArena sobre el paquete local de SPEC-207. Es un diagnóstico adaptado, ajeno a la puntuación oficial del banco completo.

| Versión y modo | Mediana s | Brutos | Caché leída | Entrada nueva + salida | Llamadas | Tandas | Controles G |
|---|---:|---:|---:|---:|---:|---:|---:|
| 213 solo | 20,294 | 7822 | 0 | 7790 | 1 | 0 | 123/132 |
| 213 chat | 100,566 | 52789 | 22991 | 29798 | 5 | 2 | 123/132 |
| 214 solo | 19,473 | 7821 | 3840 | 3857 | 1 | 0 | 123/132 |
| 214 chat | 65,655 | 55847 | 23015 | 34521 | 6 | 2 | 123/132 |

Las medianas se calculan por columna. La caché está incluida en el bruto. Restarla mide entrada nueva más salida, sin simular una ejecución en frío. La batería local compartió máquina durante parte de la serie. Tres pares permiten detectar fallos recurrentes, sin atribuir causalidad a la diferencia de tiempos.

| Intento | Modo | s | Brutos | Caché | Nuevos + salida | Especialistas por orden de asignación |
|---|---|---:|---:|---:|---:|---|
| 1 | Solo | 24,908 | 7888 | 6528 | 1360 | — |
| 1 | Chat | 77,902 | 57536 | 23015 | 34521 | Cálculo, integración, revisión, análisis |
| 2 | Chat | 63,628 | 55722 | 19175 | 36547 | Cálculo, análisis, revisión, revisión |
| 2 | Solo | 19,473 | 7821 | 3840 | 3981 | — |
| 3 | Solo | 17,877 | 7697 | 3840 | 3857 | — |
| 3 | Chat | 65,655 | 55847 | 23015 | 32832 | Cálculo, análisis, revisión, integración |

Cada chat empleó dos decisiones y cuatro ejecuciones de especialistas en dos tandas, una anticipada. En conjunto el coordinador consumió 64 227 tokens brutos y 41 262 nuevos más salida. Los especialistas consumieron 104 878 y 62 638 respectivamente. En SPEC-213 eran 65 995 y 31 582 para el coordinador, 94 367 y 63 647 para los especialistas. El aumento bruto se concentra en especialistas. El aumento tras descontar caché se concentra en el coordinador.

## Límites y decisión

Cada intento acertó 41/44. Los tres fallos comunes fueron statement_channels, assurance_total_days y clearance_total_steps. El contrato enumera claves, pero deja margen sobre la representación de canales y la acumulación de plazos y pasos. Mantuvimos el juez sin excepciones. Ninguna entrega pasó todos los controles.

Con fuentes idénticas y sin herramientas, repartir más trabajo no mejoró la calidad observada. La prueba obliga al contraste y no mide la frecuencia con que el chat lo elegiría libremente. La selección por skill, el requisito de carga, los reintentos y la reconsideración de una revisión opcional se comprobaron con pruebas locales. La mejora de calidad con una skill complementaria real queda sin demostrar. El coordinador conserva el cierre y puede volver a solicitar contraste. No hay un supervisor adicional en chat.

## Reproducción

Preparar un directorio nuevo con las acciones prepare y schema de scripts/paired-reference.py. El SHA-256 de schema.txt debe ser a5b27dac9991410851b19de4ddbf10ca70bfa1953e83645539ed8142c0b72d7c. Tras compilar el escritorio, ejecutar node scripts/test-studio-mcp.mjs --paired DIRECTORIO schema INTENTO MODO siguiendo la tabla con solo y chat. Por último ejecutar python scripts/paired-reference.py grade DIRECTORIO. Comprobar modelo, hash y controles G en cada JSON.
