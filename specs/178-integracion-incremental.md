# SPEC-178 · Contexto incremental de integración

## Requisitos y aceptación

**R178.1** [M23] Ofrecer a los agentes de implementación de Codex lecturas agrupadas con presupuesto compartido y controles individuales de ruta y permisos. Conservar límites explícitos y continuidad de páginas.

**R178.2** [M23] En relecturas tras cambios locales remitir el tramo modificado junto con intervalos exactos de prefijo y sufijo idénticos ya conocidos. Solo abreviar con la misma fuente, filtros y sesión, comparación exacta y ahorro suficiente. Respetar refresh y limitar la memoria.

## Validación

Pruebas positivas y de descarte con agente simulado. Comparar Logística y Oficio con SPEC-175, incluyendo memoria, tandas, consumo bruto, caché y dictámenes. Una ejecución por escenario no acredita una tendencia.

## Resultados de SPEC-176 a SPEC-178

Una ejecución por escenario y versión con Electron y Codex por MCP. La suite local terminó antes de los encargos reales. La duración excluye memoria posterior y comprobaciones externas.

| Métrica | Logística 175 | Logística 178 | Oficio 175 | Oficio 178 |
|---|---:|---:|---:|---:|
| Tiempo (s) | 93,184 | 101,094 | 227,698 | 252,669 |
| Tokens brutos | 89.278 | 89.355 | 178.307 | 184.940 |
| Entrada sin caché más salida | 67.128 | 55.685 | 101.844 | 103.738 |
| Coordinador | 18.170 | 18.186 | 31.033 | 32.555 |
| Especialistas | 28.800 | 28.602 | 89.102 | 91.981 |
| Supervisor | 42.308 | 42.567 | 58.172 | 60.404 |

Cada escenario mantuvo tres tandas aprobadas, cuatro entregas revisadas y ninguna intervención. Logística mantuvo dos decisiones de coordinación y Oficio tres. En Logística el supervisor no podía comprobar los datos originales del contexto privado. Se ejecutó la verificación separada. El control externo validó total y saldo de 77.216 y 64.716 céntimos.

El integrador de Oficio pasó de dos acciones de lectura a una. Ambas versiones emplearon cuatro turnos de modelo. Los registros recibidos pasaron de 2.508 a 5.001 caracteres y el integrador de 48.072 a 49.426 tokens. La ejecución nueva no requirió releer un tramo cambiado, de modo que la reconstrucción incremental solo se verificó en pruebas automatizadas. La auditoría estática fue favorable. Los controles externos verificaron 72 combinaciones de precios y recorrido de teclado a 390 y 1440 píxeles. Quedan pendientes el zoom y el lector de pantalla.

Las consultas posteriores pasaron de 16.497 a 16.471 tokens. En otro chat se identificaron los cuatro archivos creados, la auditoría favorable y las comprobaciones dinámicas que el equipo dejó pendientes. Se recuperaron el saldo y la preferencia corregida sin contaminar el proyecto aislado.

En conjunto aumentaron la duración y los tokens brutos. La reducción de entrada sin caché más salida depende del comportamiento de la caché. Esta muestra no acredita una mejora estable de rendimiento.
