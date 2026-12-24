# SPEC-135 · Presupuesto opcional en el chat

**R135.1** [M23] Se puede iniciar o continuar una conversación sin indicar tokens. El chat parte sin límite y permite activar un máximo por encargo o volver a desactivarlo en Equipo y permisos. El consumo sigue visible y los encargos activos muestran si tienen tope.

**R135.2** [M23] IPC y team_start de MCP admiten la ausencia de tokens sin asignar un valor de reserva. Los valores indicados deben ser enteros de 100 a 5.000.000. Los encargos antiguos con límite siguen siendo legibles.

**R135.3** [M23] Sin máximo se registra el consumo, pero no se aplica un corte por tokens al planificar, recuperar o ejecutar tandas. Con máximo se transmite el saldo restante y se detiene el trabajo al agotarlo. No cambian límites de tandas, profundidad, mensajes, permisos ni límites propios del agente.

## Revisión
Se omite el campo en vez de usar cero o un número artificial. Se comprueba también la replanificación tras un fallo y la continuación de chats históricos.
