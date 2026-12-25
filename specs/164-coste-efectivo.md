# SPEC-164 · Coste efectivo

## Requisitos y aceptación

**R164.1** [M23] Mostrar entrada nueva, lectura de caché y salida con simulación opcional mediante tarifas por millón.

**R164.2** [M23] No inventar precios ni confundir una estimación con una factura. No estimar si faltan datos.

## Validación

Contrastar el camino válido y un control negativo con datos locales reproducibles. Mantener compatibilidad con los registros anteriores. Los tiempos de una ejecución aislada son orientativos.

Para las rondas del encargo actual desglosar la estimación por función. Identificar los tokens de agente de reintentos registrados por intento o retryOf como subconjunto, sin volver a sumarlos. Mostrar el coste medio por tarea con resultado verificado únicamente al cierre correcto del encargo.
