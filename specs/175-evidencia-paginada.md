# SPEC-175 · Reutilización de evidencias paginadas

## Requisitos y aceptación

**R175.1** [M23] Conservar varias ventanas de lectura por fuente dentro de la misma consulta Codex. Reutilizar coincidencias exactas ya enviadas aunque haya lecturas intermedias. Mantener acotada la memoria y separar rutas, operaciones y filtros.

**R175.2** [M23] Revalidar permisos y cotejar el texto actual antes de abreviar. Al detectar cambios invalidar la evidencia incompatible. Respetar refresh, fin de contenido y continuaciones. Nunca omitir un tramo nuevo.

## Validación

Pruebas positivas y de descarte con agente simulado. Comparar Logística y Oficio con SPEC-172, incluyendo tandas, consumo bruto, caché y dictámenes. Una ejecución por escenario permite detectar regresiones sin acreditar una tendencia.
