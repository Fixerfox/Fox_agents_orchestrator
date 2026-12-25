# SPEC-172 · Agregados verificables

## Requisitos y aceptación

**R172.1** [M23] Resolver localmente agregados explícitos de listas acotadas de enteros. Comprobar suma, media, mínimo, máximo, recuento, mediana y rango sin redondear.

**R172.2** [M23] Compartir el cálculo con la verificación parcial. Aceptar únicamente coincidencia de instrucción, respuesta y registro sin efectos ni reservas. Conservar revisión por IA en caso de duda y rechazar entradas ambiguas o no enteras.

## Validación

Pruebas positivas y de descarte con agente simulado. Comparar Logística y Oficio con SPEC-169, incluyendo tandas, consumo bruto, caché y dictámenes.
