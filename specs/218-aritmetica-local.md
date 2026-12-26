# SPEC-218 · Cálculo local exacto en chat

**R218.1** [M23] Para una consulta aritmética inicial y autónoma ampliar R185.1 a agrupaciones explícitas con paréntesis hasta cuatro niveles. Conservar precedencia, asociatividad por la izquierda, hasta doce operandos de hasta quince cifras y 300 caracteres en cadenas. Solo operaciones enteras con todos los resultados intermedios seguros y divisiones exactas. No usar evaluación de código.

**R218.2** [M23] Admitir porcentajes explícitos de cantidades enteras no negativas con resultado entero seguro, por ejemplo «¿Cuánto es el 15 % de 240?». Resolver sin llamada de IA, agentes ni consumo de tokens. Ante texto adicional, instrucciones de delegación, formatos ambiguos, resultados fraccionarios, errores o seguimiento de otra conversación, conservar el flujo ordinario. No cambiar el supervisor de diagramas.

## Validación

Probar el cálculo, rechazos, contabilidad e integración de sesión. Separar las consultas locales de los resultados de SPEC-215.
