# SPEC-182 · Escrituras independientes en un turno

## Requisitos y aceptación

**R182.1** [M23] Codex puede solicitar varias escrituras de texto independientes en una decisión de implementación. Acotar el lote, validar la forma y las rutas antes de empezar. Autorizar, registrar y cotejar cada archivo por separado.

**R182.2** [M23] Ante denegación, error o cancelación, detener el lote y no aceptar su cierre. Identificar efectos parciales, sin reintentar escrituras confirmadas ni afirmar atomicidad. Conservar la ruta de escritura individual y las verificaciones posteriores.

## Validación

Pruebas positivas y de descarte sin proveedor. Comparación de Logística y Oficio con SPEC-178 y una serie histórica de referencia. Los resultados de versiones distintas no son repeticiones de una misma versión.
