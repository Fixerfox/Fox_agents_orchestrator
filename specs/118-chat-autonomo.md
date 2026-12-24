# SPEC-118 · Chat de orquestación

**R118.1** [M23] El chat conserva el objetivo y las aclaraciones por proyecto. El planificador elige agentes disponibles, propone trabajo en serie o paralelo, revisa los resultados y puede replanificar hasta terminar o agotar límites. Simulación sin red y proveedor real seleccionado.

**R118.2** [M23] El chat aplica la política guiada de SPEC-125. Las políticas anteriores se mantienen para compatibilidad con ejecuciones y clientes MCP. Asistido pide aprobación por tanda. Guiado consulta decisiones importantes. Automático avanza dentro de sus límites. Se puede aprobar, detener y responder. Los permisos de las herramientas siguen vigentes.

**R118.3** [M23] Se usan diagramas transitorios y el servicio normal de ejecución. Las tandas quedan en el historial sin llenar la biblioteca de diagramas. Se acotan rondas y tareas. El consumo se contabiliza siempre y el máximo de tokens es opcional según SPEC-135.

## Diseño y límites

Estados de la conversación en disco y en IPC

| Estado | Salida |
| --- | --- |
| planning | El coordinador propone trabajo, pregunta o termina. |
| question | La respuesta del usuario se incorpora al siguiente plan. |
| approval | Aprobar lanza la tanda. Corregir sustituye la propuesta pendiente. |
| running, paused | El servicio de ejecución admite preguntas, pausa, reanudación y cancelación. |
| completed, blocked, cancelled | Se puede continuar en el mismo hilo o empezar un chat nuevo. |

Solo se mantiene una conversación activa por proyecto. Tras reiniciar, una sesión incompleta se presenta como detenida. El consumo se contabiliza al recibir los datos del proveedor. Alcanzado el límite, no se inicia otra tanda.
