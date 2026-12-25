# SPEC-205 · Revisión profesional y wiki

## Requisitos y aceptación

**R205.1** [M23] Publicar una wiki HTML autónoma en español con navegación, búsqueda, esquemas, guía de uso, limitaciones, evaluación profesional con criterios y comparación reproducible de consumo, tiempo, iteraciones y calidad. Validar enlaces y funcionamiento sin red.

## Validación

Pruebas con Vitest y contraste con las mediciones de SPEC-202. No deducir precios del contador de tokens.

## Mediciones reales en Electron con Codex y MCP

Tres proyectos nuevos por escenario, perfil equilibrado, mismos encargos que SPEC-202. Cada fila es una ejecución. La caché está incluida en el bruto. Restarla da la entrada nueva más la salida. No son arranques con caché desactivada ni precios. Se excluyen arranque de la aplicación, verificaciones externas y preguntas posteriores.

| Caso | Tiempo (s) | Brutos | Caché | Nueva + salida |
|---|---:|---:|---:|---:|
| Logística 1 | 57,850 | 44.877 | 26.458 | 18.419 |
| Logística 2 | 52,271 | 44.268 | 22.618 | 21.650 |
| Logística 3 | 53,827 | 44.521 | 22.618 | 21.903 |
| Oficio 1 | 202,622 | 102.738 | 51.461 | 51.277 |
| Oficio 2 | 209,290 | 93.878 | 40.916 | 52.962 |
| Oficio 3 | 214,915 | 131.060 | 75.149 | 55.911 |

Medianas frente a SPEC-202. Logística baja un 4,54 % en tiempo, 6,47 % en bruto y 33,94 % en nueva más salida. Oficio baja 3,08 %, 1,42 % y 19,76 %. En los tres Oficio la integración se resolvió en una llamada con lectura inicial. En el tercero Diseño hizo cinco llamadas. Esta cola importa. Los seis encargos suman 461.342 brutos frente a 448.009 y 222.122 descontando caché frente a 292.782. Las consultas de memoria añadieron 49.266 brutos y 29.170 descontados. Total 510.608 y 251.292 frente a 497.451 y 330.704. Algunas ejecuciones coincidieron con otros ensayos en la máquina. Muestra pequeña y caché variable, sin atribución causal.

En los seis casos hubo tres tandas, dos decisiones, cuatro especialistas con auditoría estática, sin reintentos, intervención ni supervisor de chat. Logística obtuvo 77.216 céntimos y 64.716 pendientes. Oficio pasó 432 combinaciones a 390 y 1440 px, teclado, reinicio, filtro y notación exponencial. Sin prueba con lector de pantalla ni equivalencia estética demostrada. Tres de tres en recuperación, actualización, paráfrasis, aislamiento, saldo y recuerdo de cuatro archivos y del alcance estático de la revisión.

En la calibración mínima del SDK una respuesta OK costó 4.945 de entrada y 5 de salida. Reducir el catálogo de skills no produjo una mejora observable y quitar otras funciones apenas restó 82 de entrada. Se descartó la modificación global. La mejora observada del coordinador es marginal en logística y su mediana bruta subió un 2,07 % en Oficio.
