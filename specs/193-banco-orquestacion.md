# SPEC-193 · Banco de regresión de orquestación

## Requisitos y aceptación

**R193.1** [M23] Ofrecer una ejecución local reproducible de escenarios de coordinación, memoria, errores, permisos, MCP, recursos, selección de modelo y evidencias con agentes simulados. Emitir resultados legibles por máquina y código de salida fiable. No invocar proveedores automáticamente.

**R193.2** [M23] Comparar múltiples informes reales por escenario con medianas y dispersión, entrada sin caché, caché, salida, tiempo, tandas, decisiones, reintentos y calidad externa. Distinguir métricas ausentes de cero. Repetir Logística y Oficio con la referencia 187 y verificar sus salidas y la memoria posterior.

## Validación

Pruebas positivas y de descarte con Vitest. Mantener la separación entre chat y diagramas de SPEC-187. Comparación de los encargos reales documentada en SPEC-193.

## Reproducción

- `npm run test:orchestration` ejecuta la batería local con Vitest y deja tiempos, nombres y resultados en `out/orchestration-bank.json`. Funciona sin credenciales de los proveedores.
- `npm run test:studio -- --order` y `npm run test:web` ejecutan ensayos reales bajo demanda en proyectos temporales con Codex y Electron. Consumen tokens. Los ensayos de comparación añaden consultas de memoria tras el encargo y guardan sus contadores por separado.
- `node scripts/compare-runs.mjs base1.json base2.json -- nueva1.json nueva2.json` acepta informes de un solo escenario. Logística usa la colección de mediciones con pedido y control externo. Oficio usa el informe de navegador. La comparación estricta exige los cuatro agentes con el reparto de referencia, el auditor y los controles completos. Una muestra no proporciona dispersión ni permite estimar causalidad.
- Las pruebas de simultaneidad, reservas, aislamiento y perfiles usan agentes simulados y se miden por separado de los encargos reales. Un perfil con mayor esfuerzo no equivale por sí mismo a mayor calidad.

## Resultados con Codex y perfil equilibrado

Una ejecución por escenario y versión. Se excluyen las consultas posteriores de memoria de esta tabla. El total bruto incluye la entrada reutilizada. La última fila suma entrada nueva y salida, sin ponderar precios. No se forzó una ejecución en frío.

| Métrica | Logística 187 | Logística 193 | Oficio 187 | Oficio 193 |
| --- | ---: | ---: | ---: | ---: |
| Tiempo (s) | 57,402 | 66,644 | 202,664 | 236,865 |
| Tandas | 3 | 3 | 3 | 3 |
| Decisiones del coordinador | 2 | 2 | 2 | 2 |
| Tokens brutos | 45.912 | 47.162 | 100.432 | 95.024 |
| Entrada en caché | 10.693 | 14.701 | 41.620 | 27.259 |
| Entrada nueva | 32.516 | 29.243 | 45.092 | 50.256 |
| Salida | 2.703 | 3.218 | 13.720 | 17.509 |
| Entrada nueva + salida | 35.219 | 32.461 | 58.812 | 67.765 |

Ambos encargos mantuvieron cuatro especialistas, incluida la auditoría independiente solicitada, sin supervisor de chat. En 193 no hubo reintentos ni intervención. Las tres fases de los encargos originales se conservaron. Las pruebas simuladas cubren el desbloqueo por dependencias dentro de una misma propuesta.

- Logística pasó los controles de importes y transferencias con 49 unidades facturadas, 4 pendientes, 77.216 céntimos de total y 64.716 de saldo. La memoria recuperó la preferencia actualizada y el saldo. Se verificó el aislamiento entre proyectos.
- Oficio pasó 144/144 controles a 390 y 1440 px, además de la comprobación de teclado y restablecimiento. La auditoría del especialista fue estática. Los controles de navegador fueron externos y no se probó lector de pantalla. Una conversación nueva recuperó los cuatro archivos y distinguió el dictamen de las verificaciones pendientes.

En conjunto el tiempo aumentó un 16,7 %, los tokens brutos bajaron un 2,8 % y la entrada nueva más salida aumentó un 6,6 %. En Oficio se reutilizaron 14.361 tokens menos y se generaron 3.789 más. Incluyendo las consultas posteriores de memoria, el total bruto pasó de 162.780 a 158.740 y la entrada nueva más salida de 98.947 a 109.100. Los controles de calidad se mantienen en esta muestra. No se acredita una mejora general de rendimiento.
