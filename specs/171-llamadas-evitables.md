# SPEC-171 · Decisiones independientes evitables

## Requisitos y aceptación

**R171.1** [M23] Permitir anticipar una auditoría de solo lectura con revisor independiente y entradas tipadas de la entrega verificada. Conservar revisión individual, autorización normal y cierre explícito.

**R171.2** [M23] Responder localmente con DESCONOCIDO solo en consultas de preferencia explícitas que lo soliciten cuando el índice habilitado está vacío, sin reglas ni contexto. En caso de ambigüedad conservar la interpretación del coordinador.

## Validación

Pruebas positivas y de descarte con agente simulado. Comparar Logística y Oficio con SPEC-169, incluyendo tandas, consumo bruto, caché y dictámenes.
