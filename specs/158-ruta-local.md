# SPEC-158 · Respuesta local

## Requisitos y aceptación

**R158.1** [M23] Resolver sin modelo la consulta literal de un atributo vigente inequívoco en un chat nuevo.

**R158.2** [M23] Ante reglas, contexto adicional, dudas o versiones no vigentes, delegar al coordinador.

## Validación

Contrastar el camino válido y un control negativo con datos locales reproducibles. Mantener compatibilidad con los registros anteriores. Los tiempos de una ejecución aislada son orientativos.

El acuse literal «entendido» para una declaración simple de preferencia se puede resolver localmente con memoria activa y sin reglas ni contextos adicionales. Mantener el guardado normal y no confirmar ejecución, cambios de archivos ni solicitudes compuestas. La consulta admite también «¿Cuál es mi …?» para atributos del proyecto.
