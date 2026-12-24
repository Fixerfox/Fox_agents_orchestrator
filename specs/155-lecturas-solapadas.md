# SPEC-155 · Lecturas solapadas en Codex

## Contrato y aceptación

**R155.1** [M23] En un mismo hilo comparar el contenido real de lecturas locales, incluidos lotes e Inspect. Reutilizar intervalos contenidos o prefijos ya comunicados, conservando el tramo nuevo, su posición y la continuación.

**R155.2** [M23] Volver a comprobar permisos y contenido. Separar rutas y filtros. refresh:true devuelve la página íntegra y una modificación de la zona reutilizada impide omitirla.

## Revisión y límites

Estado efímero acotado. Sin referencias a páginas de otros hilos. Comprobar cambios, refresco, solapamiento parcial y paginación.
