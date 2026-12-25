# SPEC-173 · Supervisión adaptativa de entregas parciales

## Requisitos y aceptación

**R173.1** [M23] En una tanda individual de texto y solo lectura, permitir que el modelo de verificación evalúe el paso y la tanda en una misma llamada. Exigir contrato estructurado, evidencia completa y dos dictámenes explícitos. Las dependencias múltiples solo se admiten con contratos anticipados verificados.

**R173.2** [M23] Mantener verificación separada ante dudas, avisos, acciones, cambios de archivos, auditorías, alto riesgo, intervención o respuesta incompleta. No reutilizar el dictamen si cambia la salida. Conservar aprobación final del coordinador y contabilizar una sola vez.

## Validación

Pruebas positivas y de descarte con agente simulado. Comparar Logística y Oficio con SPEC-172, incluyendo tandas, consumo bruto, caché y dictámenes. Una ejecución por escenario permite detectar regresiones sin acreditar una tendencia.

## Resultados conjuntos de SPEC-173 a SPEC-175

Una ejecución por escenario y versión vía MCP con Electron y Codex. Se comparan los contadores corregidos de SPEC-172. La duración corresponde al encargo principal y excluye memoria posterior y comprobaciones externas.

| Métrica | Logística 172 | Logística 175 | Oficio 172 | Oficio 175 |
|---|---:|---:|---:|---:|
| Tiempo (s) | 101,098 | 93,184 | 274,957 | 227,698 |
| Tokens brutos | 88.696 | 89.278 | 187.753 | 178.307 |
| Entrada sin caché más salida | 54.002 | 67.128 | 116.984 | 101.844 |
| Coordinador | 18.083 | 18.170 | 31.977 | 31.033 |
| Especialistas | 28.781 | 28.800 | 95.515 | 89.102 |
| Supervisor | 41.832 | 42.308 | 60.261 | 58.172 |

En las dos versiones cada escenario tuvo cuatro entregas revisadas, tres tandas aprobadas, cero alertas y cero intervenciones. En Logística el supervisor dejó pendiente el contraste independiente del cálculo y se conservó la verificación separada. El control externo validó total y saldo de 77.216 y 64.716 céntimos.

El auditor de Oficio pasó de dos llamadas de lectura a una y de 36.289 a 21.640 tokens. Integración pasó de 37.743 a 48.072. La auditoría estática fue favorable. Se comprobaron aparte las 72 combinaciones de precios y el recorrido de teclado en cada tamaño, 390 y 1440 píxeles. No se comprobó el lector de pantalla.

La memoria posterior pasó de 16.439 a 16.497 tokens. Recuperó el saldo y la preferencia vigente sin contaminar el proyecto aislado. En Oficio identificó los cuatro archivos y el dictamen con una reserva sobre la creación individual. Los registros de ejecución confirman las cuatro creaciones. Los recursos específicos de agente no se comparten automáticamente en la consulta general.
