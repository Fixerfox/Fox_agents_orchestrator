# Cómo evaluar el Orquestador frente a otros sistemas

## Qué significa la nota

El 8,3 de la [wiki](wiki.html#revision) es una valoración interna de uso profesional en escritorio. No hay un resultado de competición asociado. La experiencia de uso, la trazabilidad y los permisos importan para operar un producto, aunque un banco de algoritmos solo observe la respuesta final.

Hay referencias formales para evaluar IA. [ISO/IEC TS 42119-2:2025](https://www.iso.org/obp/ui?_escaped_fragment_=iso%3Astd%3Aiso-iec%3Ats%3A42119%3A-2%3Aed-1%3Av1%3Aen) describe las pruebas de sistemas de IA. [ISO/IEC 25059:2023](https://www.iso.org/obp/ui?_escaped_fragment_=iso%3Astd%3Aiso-iec%3A25059%3Aed-1%3Av1%3Aen) organiza las características de calidad. La [iniciativa del NIST](https://www.nist.gov/news-events/news/2026/02/announcing-ai-agent-standards-initiative-interoperable-and-secure) aborda la interoperabilidad y seguridad de los agentes. Ninguna de estas fuentes da una clasificación universal del rendimiento de un coordinador.

## Qué probar primero

| Pregunta | Referencia | Cómo aplicarla |
|---|---|---|
| ¿Mejora el coordinador el trabajo del mismo modelo? | [WorkflowArena](https://github.com/Einsia/WorkflowArena) y su [artículo](https://arxiv.org/abs/2611.12856) | Prioridad para chat. 145 tareas en ocho dominios con espacios de trabajo y verificadores separados. Dejar libre el reparto. Medir tanto el resultado como la organización. |
| ¿Elige herramientas compatibles y respeta las dependencias? | [OrchestrationBench de Kakao](https://github.com/kakao/OrchestrationBench) | Contrastar el plan con las dependencias válidas. Aceptar órdenes equivalentes entre ramas independientes. En diagramas fijados por el usuario se mide ejecución del recorrido, no capacidad de diseñarlo. |
| ¿Qué ocurre si un especialista se equivoca? | [OrchestrateBench](https://github.com/anote-ai/Research-OrchestrateBench) | Evaluar selección de estrategia, recuperación y errores en cadena. Comprobar si se propaga un dato incorrecto o si se repite una acción con efectos. |
| ¿Colabora el equipo o solo aumenta las llamadas? | [MultiAgentBench, ACL 2025](https://aclanthology.org/2025.acl-long.421/) | Evaluar hitos intermedios, contribución de cada especialista y calidad de la comunicación. |
| ¿Cómo separar al juez del participante? | [AgentBeats](https://docs.agentbeats.dev/) | El evaluador dirige el ejercicio. A2A gestiona las tareas y MCP permite trabajar con herramientas. La integración con MCP por sí sola no acredita compatibilidad con A2A. |

## Protocolo para una comparación externa

1. Fijar versión del banco, dependencias, modelo, esfuerzo, permisos, presupuesto y recursos. Registrar el tiempo de arranque aparte. Mantener las referencias y los verificadores fuera del proyecto del participante. No entregar la solución en el contexto de los agentes.
2. Comparar por parejas un único agente y el chat con delegación libre. Medir el diagrama como tercera condición separada. No atribuir al coordinador las decisiones que ya dictaba el enunciado.
3. En una primera serie explorar tareas de distintos dominios y dificultades con repeticiones alternando el orden. Separar proyecto nuevo y continuidad con memoria. Conservar los fallos, las cancelaciones y el tiempo empleado antes del bloqueo. Una selección parcial debe etiquetarse como piloto.
4. Informar de éxito autónomo sobre todos los intentos, puntuación del verificador, intervenciones necesarias e innecesarias, bloqueos prudentes y fallos silenciosos. Un auditor que descubre una deficiencia real suma evidencia a la revisión, pero no convierte en correcta la entrega fallida.
5. Publicar llamadas, tandas, profundidad de dependencias, reintentos, herramientas, tokens brutos, caché y salida. Dividir el consumo de todos los intentos entre las entregas válidas para obtener el coste en tokens por éxito. Comparar medianas y dispersión. Solo atribuir un efecto a la caché si se controla en el experimento.
6. Antes de publicar una puntuación comparable, ejecutar el protocolo original completo y comprobar las condiciones de distribución de los datos. No enviar proyectos privados a un evaluador externo.

Las pruebas realizadas aquí están documentadas en [SPEC-205](../specs/205-revision-profesional.md) y [SPEC-206](../specs/206-transferencia.md). La [comparativa emparejada](comparativa-207.html) incluye un piloto adaptado de WorkflowArena y OrchestrateBench. La [SPEC-207](../specs/207-comparativa.md) detalla las diferencias con los protocolos completos y cómo reproducir las mediciones.

## Segunda serie

La [evolución por escenario](evolucion-213.md) contrasta las mismas entradas y GPT-6.3 Astra antes y después de las mejoras de coordinación. Consulta la [serie final](comparativa-213.html), la [serie inicial con dos intervenciones](comparativa-213-inicial.html) y el [protocolo y gasto total](../specs/213-revision-adaptativa.md). Las dos series comparten los nueve pares libres. Solo se repitieron los tres pares afectados por la segunda corrección.
