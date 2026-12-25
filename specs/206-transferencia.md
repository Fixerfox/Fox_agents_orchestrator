# SPEC-206 · Transferencia a dominios nuevos

**R206.1** [M23] Ofrecer dos encargos reales opcionales en proyectos efímeros vía MCP. Uno resuelve asignaciones óptimas con restricciones. Otro reconstruye incidentes de telemetría con eventos desordenados y revisiones. El coordinador decide el reparto entre especialistas y un perfil irrelevante. Registrar tiempos, uso, plan, revisión y fuentes. Nunca ejecutar las entregas en Node con los privilegios de la aplicación.

**R206.2** [M23] Separar el enunciado de los casos reservados y sus referencias deterministas. Evaluar empates, imposibilidad, correcciones tardías, umbrales, cambios de dispositivo y ausencia de mutaciones. Mostrar fallos sin sustituir el resultado generado. Una muestra exploratoria no acredita rendimiento medio.

**R206.3** [M23] Añadir un tercer reto sin código. Reconciliar una cronología con desfases de reloj, testimonios contradictorios, descartes, impacto y causa incierta. Usar datos públicos ficticios agregados en la ejecución real. Probar localmente con el motor simulado que un dato dirigido solo llega al destinatario. Conservar con la entrega las preguntas que impiden el cierre.

## Validación

Probar oráculos y selección de escenarios sin red y contrastar las entregas reales en un entorno de navegador aislado.

**R206.4** [M23] Si el coordinador intenta cerrar sin resolver discrepancias de revisión, mantener el bloqueo y mostrar resumen provisional y razones del revisor dentro del encargo, acotadas y filtradas. Evitar exponer otros campos o secretos. No consumir otro turno de modelo para explicar el bloqueo.

## Evaluación exploratoria

Una ejecución por dominio. Electron con perfil temporal, Codex y control por MCP. En ambos algoritmos el coordinador eligió Datos y Motor en paralelo, después Enlace y al final Control. Descartó Audio. En el festival eligió Operaciones y Atención, después Cabina, Redacción y Control. Descartó Música. No se asignó un supervisor adicional. El tiempo mide hasta la finalización o la solicitud de intervención, sin comprobaciones externas.

| Reto | Segundos | Brutos | Caché | Nueva + salida | Tandas | Resultado |
|---|---:|---:|---:|---:|---:|---|
| Telemetría | 115,849 | 64.168 | 29.312 | 34.856 | 3 | Cierre autónomo y 504/504 |
| Telescopio | 192,846 | 95.996 | 50.986 | 45.010 | 3 | 304/305 y decisión necesaria |
| Festival | 162,654 | 94.388 | 30.220 | 64.168 | 4 | Cálculos correctos y cierre pendiente |

El banco cancela cuando hace falta intervención y conserva lo producido. El telescopio pasó los 304 casos iniciales. Control señaló que al convertir el resultado a Number se perdía una unidad en la suma de dos enteros seguros. La sonda adicional confirmó 9007199254740992 en lugar de 9007199254740993. Se mantiene la entrega original como fallo. El contrato de representación requiere una decisión de compatibilidad.

Festival reconstruyó 18:03–18:17 UTC, 14 minutos, cuatro conexiones confirmadas y una alerta adicional pendiente. No confundió la secuencia temporal con causalidad. Se pedía un agregado definitivo inexistente. Control lo detectó y el cierre omitió explicar la discrepancia. R206.4 corrige el mensaje con datos de la revisión sin levantar el bloqueo. La corrección se verifica localmente sin repetir el gasto real. Al reproducir el cierre con las tandas originales y el resumen de Redacción como propuesta se mantiene la pregunta, aparecen los 14 minutos y se identifica el agregado que falta. Las fuentes reales del ejercicio fueron ficticias y agregadas. El aislamiento dirigido se comprueba por separado en communication.test.ts con adaptador simulado.

## Reproducción

Con escritorio de desarrollo compilado y Codex autenticado, ejecutar de forma individual. Cada prueba consume tokens. La salida Resultados indica la carpeta que sustituye a DIRECTORIO. Evaluar las fuentes en Electron incluso si el banco detuvo el chat.

```text
node scripts/test-studio-mcp.mjs --schedule
node scripts/test-studio-mcp.mjs --telemetry
node scripts/test-studio-mcp.mjs --incident
npx electron scripts/check-transfer.mjs schedule DIRECTORIO
npx electron scripts/check-transfer.mjs telemetry DIRECTORIO
```

## Comparabilidad externa

- [WorkflowArena](https://github.com/Einsia/WorkflowArena) es el mejor ajuste para estudiar delegación autónoma frente al mismo modelo individual. Su [protocolo](https://arxiv.org/abs/2611.12856) incluye 145 tareas en ocho dominios y verificación separada. Requiere preparar los entornos y respetar los verificadores originales.
- [OrchestrationBench de Kakao](https://github.com/kakao/OrchestrationBench) permite evaluar planificación mediante grafos y uso de herramientas virtuales en 17 dominios.
- [OrchestrateBench](https://github.com/anote-ai/Research-OrchestrateBench) separa selección de estrategia, descomposición, recuperación y propagación de fallos.
- [MultiAgentBench, ACL 2025](https://aclanthology.org/2025.acl-long.421/) estudia colaboración con indicadores por hitos. La [iniciativa de estándares de NIST](https://www.nist.gov/news-events/news/2026/02/announcing-ai-agent-standards-initiative-interoperable-and-secure) aborda interoperabilidad y seguridad.

Estas pruebas locales no son ejecuciones de esos bancos. Para una comparación externa hay que fijar modelo, esfuerzo, permisos, recursos y presupuesto por tarea. Alternar ejecuciones individuales y coordinadas sobre las mismas entradas y puntuar con los verificadores originales. Separar éxito autónomo, éxito con ayuda y bloqueo justificado. Publicar dispersión y coste por entrega válida. Etiquetar cualquier subconjunto o adaptación sin atribuirle una clasificación oficial.
