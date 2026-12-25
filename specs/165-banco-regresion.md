# SPEC-165 · Banco de regresión

## Requisitos y aceptación

**R165.1** [M23] Comparar informes locales de ejecuciones repetidas con mediana y rango para duración, tokens, caché y supervisión.

**R165.2** [M23] Detectar pérdida de calidad en resultados o revisión independientemente del ahorro. No ejecutar modelos ni aceptar registros insuficientes.

## Validación

Contrastar el camino válido y un control negativo con datos locales reproducibles. Mantener compatibilidad con los registros anteriores. Los tiempos de una ejecución aislada son orientativos.

Ejecutar `node scripts/compare-runs.mjs base.json -- actual.json` con uno o varios informes de cada lado del separador. Para Logística se toma solo el encargo de pedido, excluyendo consultas de memoria. Exigir tres tandas y las cuatro especialidades previstas en los escenarios de referencia. Los resultados no válidos producen un estado de salida de error.

Validar cada categoría de uso antes de agregar. Rechazar fallos de revisión aunque otro agente haya sido revisado dos veces. Registrar intervenciones y porcentaje de éxito de la serie.
