# SPEC-168 · Comprobaciones deterministas de entregas

## Contrato y aceptación

**R168.1** [M23] Verificar los campos y tipos de los contratos de las tandas anticipadas antes de delegar. Distinguir enteros seguros, números finitos, booleanos, cadenas, listas y objetos sin coerciones.

**R168.2** [M23] Ampliar la comprobación aritmética exacta a divisiones enteras y recuentos. Ante una prueba incompleta conservar revisión de IA. Mantener controles de archivos, formatos y dependencias ya establecidos.

## Revisión y límites

No evaluar código del modelo. Los contratos son precondiciones de avance, no sustituyen la comprobación de la finalidad.
