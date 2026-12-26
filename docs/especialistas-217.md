# Qué ahorra reducir el contexto de los especialistas

El perfil reducido se aplicó en las seis tareas con skills de la serie distribuida. Los especialistas consumieron 2.483 tokens brutos menos en total. El coordinador consumió 64 más. El ahorro conjunto fue de 2.419 tokens brutos, un 3,0 %. No se observó una mejora relevante de tiempo.

## Qué cambió

El coordinador puede solicitar `contextOnly` si la tarea se resuelve con los datos aportados y las skills del especialista. El adaptador de Codex comprueba después qué se cargó realmente. Para aplicar el perfil reducido a una skill exige que sea obligatoria, esté incluida íntegra en la petición y que en la carpeta resuelta solo exista SKILL.md. Se conservan las preguntas, los contratos, el contexto textual, las instrucciones del agente y los avisos. Se omiten el listado del proyecto, las rutas de las skills y las herramientas de archivos.

Si hay dependencias de disco, un servidor MCP asignado, adjuntos, una skill opcional, un reintento o dudas sobre los recursos disponibles, se conserva la vía ordinaria. La comprobación de carpeta no interpreta el significado de la skill. Si el especialista necesita una fuente externa que no recibió, debe indicar el límite. La selección de la tarea sigue dependiendo del coordinador.

El evento `knowledge.used` registra `contextOnly` cuando se aplica. El banco distingue la petición del planificador de la aplicación efectiva en cada nodo. Se conservan las señales de carga, los identificadores de origen y el número de intentos y llamadas a herramientas.

## Comparación con SPEC-216

Se repitieron las nueve muestras de [SPEC-215](capacidades-215.md) con GPT-6.3 Astra. Se verificaron los hashes, el modelo, la evaluación, los agentes y las trazas de los dos ensayos. Los tiempos excluyen preparación y evaluación. Cada columna de tiempo y tokens es una mediana independiente de tres variantes. Las llamadas y tandas son por encargo.

| Modo | Versión | s | Brutos | Caché leída | Entrada nueva + salida | Llamadas | Tandas | Campos acumulados |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Codex solo | 216 | 5,033 | 5477 | 3840 | 1637 | 1 | 0 | 18/18 |
| Codex solo | 217 | 5,172 | 5482 | 3840 | 1642 | 1 | 0 | 18/18 |
| Chat con documentos | 216 | 5,606 | 6455 | 3840 | 2615 | 1 | 0 | 18/18 |
| Chat con documentos | 217 | 5,634 | 6459 | 3840 | 2611 | 1 | 0 | 18/18 |
| Chat distribuido | 216 | 20,531 | 26849 | 9901 | 16948 | 4 | 1 | 18/18 |
| Chat distribuido | 217 | 20,516 | 26028 | 17596 | 8432 | 4 | 1 | 18/18 |

Las nueve entregas respetaron el formato y omitieron marcas internas. Con documentos, el chat respondió directamente. Sin ellos, pidió los datos a Planta y Tarifas en una sola tanda. Cada agente devolvió su referencia en outputs y el coordinador integró ambas en la respuesta. Ningún agente consultó herramientas externas y no se llamó a Archivo. No hubo reintentos, intervención ni supervisor.

## Desglose del consumo distribuido

| Tres encargos | Brutos 216 → 217 | Caché 216 → 217 | Nueva + salida 216 → 217 |
|---|---:|---:|---:|
| Coordinador | 40964 → 41028 | 22023 → 29748 | 18941 → 11280 |
| Especialistas | 39499 → 37016 | 11520 → 23040 | 27979 → 13976 |
| Total | 80463 → 78044 | 33543 → 52788 | 46920 → 25256 |

Las entradas de los especialistas bajaron de 38.799 a 36.120 tokens. Las salidas pasaron de 700 a 896, por lo que la reducción bruta fue del 6,3 %. La entrada conjunta de cada pareja bajó en las tres variantes, en 896, 861 y 922 tokens.

La diferencia acumulada tras restar la caché fue de 21.664 tokens, un 46,2 %. De esa diferencia, 19.245 corresponden a más lecturas de caché y 2.419 a menos tokens brutos. El banco no desactiva la caché y no estima el coste monetario. El número de llamadas se mantiene. Frente a los 89.258 tokens brutos distribuidos de SPEC-215, los dos cambios consecutivos de coordinador y especialistas reducen el total observado un 12,6 %.

## Cálculos locales independientes de la serie

En el escritorio, mediante el MCP de pruebas con motor simulado y agentes disponibles, se comprobaron dos consultas iniciales. La aplicación respondió a `(56 + 8) / (6 - 2)` con 16 y a `15 % de 240` con 36. Ambos chats terminaron sin decisiones de modelo, tandas ni tokens. Los tests de integración también verifican que un seguimiento o una instrucción de delegación conserva el paso por el coordinador.

La vía local admite expresiones enteras acotadas con divisiones exactas y porcentajes explícitos de resultado entero. Una consulta ambigua, con unidades adicionales o con resultados fraccionarios conserva el flujo ordinario. Las dos comprobaciones locales se excluyen del promedio y de los totales del banco.

## Alcance y reproducción

Las tres variantes sintéticas miden reparto con datos complementarios, no tareas con edición de archivos, dependencias de red ni modelos distintos. Cada combinación se ejecutó una vez por serie. La caché observada y las duraciones pueden variar.

Para reproducir el ensayo con Codex autenticado, compilar con `npm run build:desktop` y ejecutar `node scripts/distributed.mjs out/nueva-serie` en un directorio nuevo. Las nueve muestras consumen tokens. Para las comprobaciones locales, usar `node scripts/test-studio-mcp.mjs` sin opciones de proveedor real.

[Mediciones anteriores](mediciones-216.json) · [Mediciones actuales](mediciones-217.json) · [Especialistas](../specs/217-especialistas-con-datos.md) · [Cálculo local](../specs/218-aritmetica-local.md)
