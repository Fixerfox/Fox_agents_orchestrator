# SPEC-210 · Contratos de salida inferidos

**R210.1** [M23] Si el productor carece de contrato, inferir campos tipados del primer paso anticipado que los selecciona explícitamente. Rechazar inferencias dudosas, respetar el contrato manual y validar el resultado real.

## Validación

Pruebas Vitest y contraste emparejado con SPEC-207, conservando el modelo, las entradas, los jueces y los intentos fallidos.
