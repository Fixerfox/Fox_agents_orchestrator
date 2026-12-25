# SPEC-188 · Dependencias dentro de la tanda

## Requisitos y aceptación

**R188.1** [M23] Admitir after con tareas anteriores de la misma propuesta y campos explícitos de outputs. Lanzar cada consumidor al terminar sus productores, aunque otra rama siga activa. Respetar límites, autorización, pausa y cancelación. Con dependencias explícitas permitir hasta ocho tareas por propuesta, limitando el trabajo simultáneo al mínimo entre el límite de chat y el motor. Si hay recuperación no reconstruir referencias a tareas fallidas ni ampliar contratos. Conservar next para planes entre tandas y volver al coordinador ante contratos fallidos.

**R188.2** [M23] Rechazar referencias circulares, ausencias, incidencias y entregas truncadas antes de llamar al consumidor. Proyectar exclusivamente los campos pedidos sin reenviar la salida bruta, ni a través de memoria de ejecución o descripciones de otros nodos. Conservar la memoria de proyecto autorizada. Mostrar dependencias y conservar la selección en el historial. No guardar un flujo que perdería las restricciones de entrega.

## Validación

Pruebas positivas y de descarte con Vitest. Mantener la separación entre chat y diagramas de SPEC-187. Comparación de los encargos reales documentada en SPEC-193.
