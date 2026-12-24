# SPEC-156 · Contexto entre llamadas a herramientas

## Contrato y aceptación

**R156.1** [M23] Comprobar el contenido guardado por Write para evitar relecturas de verificación. Informar al agente del alcance exacto de la comprobación y reutilizar el texto escrito solo después de cotejarlo.

**R156.2** [M23] Compactar listados y esquemas idénticos ya enviados en el turno. Admitir refresco explícito y no omitir errores, resultados dinámicos de MCP ni esquemas nuevos.

## Revisión y límites

La comprobación de guardado no acredita pruebas funcionales. No se modifica la contabilidad ni se eliminan mensajes anteriores del SDK.
