# SPEC-179 · Contraste local de contexto privado

## Requisitos y aceptación

**R179.1** [M23] Cotejar localmente una entrega explícita de datos escalares con el objeto JSON completo del contexto del mismo especialista de solo lectura y de la misma instantánea. Comunicar al supervisor solo la coincidencia íntegra, sin campos ni valores nuevos.

**R179.2** [M23] Ante contexto ambiguo, conflicto, secretos, ausencia, cambio o diferencia de tipo, no emitir confirmación. Reconocer PIN como componente de nombre, sin confundirlo con una sílaba de otra palabra. No inferir corrección de cálculos ni suprimir revisiones o avisos.

## Validación

Pruebas positivas y de descarte sin proveedor. Comparación de Logística y Oficio con SPEC-178 y una serie histórica de referencia. Los resultados de versiones distintas no son repeticiones de una misma versión.
