# SPEC-152 · Recuperación vectorial local

## Contrato y aceptación

**R152.1** [M23] Construir embeddings dispersos de términos y conceptos relacionados por coaparición en el corpus visible. Usar similitud coseno para recuperar vocabulario propio sin red, proveedor ni tokens adicionales.

**R152.2** [M23] Filtrar antes de vectorizar, exigir evidencia repetida y mantener prioridad literal. Sin corpus suficiente conservar la recuperación de SPEC-144.

## Revisión y límites

Pruebas con términos sin coincidencia directa, una única asociación accidental y aislamiento. No son embeddings neuronales.
