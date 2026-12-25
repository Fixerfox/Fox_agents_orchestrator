# SPEC-162 · Invalidación incremental

## Requisitos y aceptación

**R162.1** [M23] Vincular las evidencias del chat a archivos propios y de sus predecesores transitivos.

**R162.2** [M23] Excluir las pruebas afectadas por cambios sin invalidar ramas independientes. No revelar rutas privadas en el contexto del modelo.

## Validación

Contrastar el camino válido y un control negativo con datos locales reproducibles. Mantener compatibilidad con los registros anteriores. Los tiempos de una ejecución aislada son orientativos.
