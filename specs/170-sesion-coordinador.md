# SPEC-170 · Sesión acotada del coordinador

## Requisitos y aceptación

**R170.1** [M23] Reutilizar en Codex el hilo inicial para una decisión posterior del mismo encargo. Enviar el estado actualizado sin duplicar objetivo, equipo e instrucciones estables. Contabilizar íntegramente el consumo del hilo. Codex informa acumulados al reanudar, por lo que se suma solo el incremento de entrada, caché y salida confirmado en el mismo hilo (R129.4). Registrar decisiones y reanudaciones confirmadas por encargo sin exponer identificadores.

**R170.2** [M23] Invalidar ante cambios de contexto, usuario, catálogo, configuración o recuperación. Sin identificador o si el hilo ya no existe, usar la petición completa. Nunca compartir hilos con supervisor, agentes u otros encargos.

## Validación

Pruebas positivas y de descarte con agente simulado. Comparar Logística y Oficio con SPEC-169, incluyendo tandas, consumo bruto, caché y dictámenes.

## Resultado conjunto de SPEC-170 a SPEC-172

Una ejecución por escenario y versión con Codex y Electron vía MCP. La suite local coincidió parcialmente con SPEC-169 y terminó antes de los ensayos de SPEC-172. Las duraciones excluyen consultas posteriores de memoria y controles externos.

| Métrica | Logística 169 | Logística 172 | Oficio 169 | Oficio 172 |
|---|---:|---:|---:|---:|
| Tiempo (s) | 109,268 | 101,098 | 263,211 | 274,957 |
| Tokens brutos | 94.703 | 88.696 | 181.373 | 187.753 |
| Entrada sin caché más salida | 71.663 | 54.002 | 119.401 | 116.984 |
| Coordinador | 24.737 | 18.083 | 30.704 | 31.977 |
| Especialistas | 28.552 | 28.781 | 90.882 | 95.515 |
| Supervisor | 41.414 | 41.832 | 59.787 | 60.261 |
| Tandas anticipadas de tres | 1 | 2 | 1 | 1 |

La telemetría inicial de SPEC-172 sumó dos veces el primer turno reanudado. Se reprodujeron los contadores del SDK en el adaptador corregido. En Logística el acumulado pasó de 6.793 entradas y 1.313 salidas a 16.532 y 1.551. En Oficio pasó de 6.883 y 1.325 a 18.614 y 1.774, más una decisión nueva de 11.312 y 277. Se contabiliza una sola vez cada acumulado final. Las consultas de memoria posteriores bajaron de 21.552 a 16.439 tokens en conjunto.

Ambos encargos aprobaron las tres tandas y las cuatro revisiones sin alertas ni intervención. La auditoría de Oficio fue estática. Los controles externos verificaron los importes de Logística y 72 combinaciones de precios de Oficio en cada anchura, 390 y 1440 píxeles, además del recorrido de teclado. Queda sin probar el lector de pantalla. Una muestra no demuestra una mejora estable de latencia o consumo.
