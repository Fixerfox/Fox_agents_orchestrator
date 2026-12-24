# SPEC-146 · Supervisión según riesgo

## Contrato y aceptación

**R146.1** [M23] Una expresión entera simple de solo lectura puede reutilizar la revisión parcial cuando coinciden cálculo independiente, texto y entrega estructurada.

**R146.2** [M23] Cambios, errores, ambigüedad, resultados contradictorios y trabajo complejo conservan la revisión completa. Nunca se omite la revisión del agente.

## Revisión y límites

Sin evaluación de código. Rechazar desbordamientos y afirmaciones adicionales.

## Matriz de decisión

| Evidencia | Cierre |
| --- | --- |
| Expresión binaria o suma de lista entera explícita con entrega exacta | Revisión del paso y prueba local |
| Respuesta de lectura MCP o producto verificable | Mantener los controles de SPEC-134 |
| Reintento, intervención, trabajo complejo, escritura o evidencia contradictoria | Verificación completa con supervisor habilitado |

Una auditoría completa conserva la evidencia y el veredicto del supervisor. Nunca se permite que el modelo declare su propia exención.
