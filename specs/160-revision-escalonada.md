# SPEC-160 · Cierre proporcional

## Requisitos y aceptación

**R160.1** [M23] Conservar la revisión de cada paso y permitir reutilizarla para una entrega simple, textual, aislada y estructurada sin reservas.

**R160.2** [M23] Exigir verificación completa ante múltiples pasos, efectos, correcciones, datos incompletos o dudas. Registrar el motivo del cierre.

## Validación

Contrastar el camino válido y un control negativo con datos locales reproducibles. Mantener compatibilidad con los registros anteriores. Los tiempos de una ejecución aislada son orientativos.

Una entrega de riesgo bajo puede emplear la revisión del paso como cierre si la instrucción y el objetivo son idénticos, se solicita un objeto JSON con claves explícitas y su texto coincide íntegramente con los campos entregados. La prueba local verifica la forma y la revisión del paso responde de la semántica. Si existen condiciones adicionales, reservas, entradas heredadas u operaciones externas, se aplica la ruta completa salvo pruebas deterministas previas.
