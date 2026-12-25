# SPEC-169 · Medición del coste base de Codex

## Contrato y aceptación

**R169.1** [M23] Medir de forma explícita una consulta mínima sin herramientas con el mismo adaptador de un turno y separar entrada, caché y salida. No lanzar calibraciones al abrir el programa.

**R169.2** [M23] Comparar localmente trazas de consumo con la referencia medida sin descontarla del presupuesto ni asumir que representa exclusivamente sobrecarga del proveedor.

## Revisión y límites

Distinguir referencia empírica y precio. Una muestra no garantiza latencias ni consumo futuros.

## Protocolo reproducible

1. Ejecutar `node scripts/codex-baseline.mjs --live` únicamente para calibrar. Guardar la línea JSON en UTF-8 como `out/base169.json`. Usa la sesión configurada de Codex y consume una consulta.
2. Ejecutar `npm run test:studio -- --order` y `npm run test:web` para los escenarios reales, en serie. Comparar tandas, verificaciones y entregas antes de interpretar el coste.
3. Usar `node scripts/codex-baseline.mjs --compare out/base169.json out/trazas.json` sin acceso al motor. La entrada es una lista de objetos con `label` y `usage.planner` del chat. Para estimar la diferencia por llamada, elegir solo encargos resueltos con una única consulta del coordinador. En encargos de varias llamadas se compara su entrada acumulada con una referencia única.
4. Informar por separado del total bruto, la parte en caché, la latencia y la muestra de calibración. La caché está incluida en la entrada. Mantener el mismo modelo, cuenta y adaptador al comparar.
