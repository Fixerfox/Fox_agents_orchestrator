# SPEC-189 · Exclusión de recursos del chat

## Requisitos y aceptación

**R189.1** [M23] Reservar los servidores MCP asignados al agente y las rutas relativas de escritura declaradas en writes. Comparar sin distinguir mayúsculas, rechazar rutas ambiguas y serializar conflictos en la misma tanda. Mantener el aislamiento de ramas para escrituras no declaradas.

**R189.2** [M23] Bloqueos compartidos entre chats del mismo proceso para un servidor del mismo identificador. Adquirir todos los recursos juntos sin bloquear tareas ajenas. Declarar una escritura requiere un agente con permiso de escritura. Las rutas se reservan dentro del proyecto activo y los servidores entre chats. Liberar al terminar, fallar o cancelar. Hacer visibles las esperas sin transferir datos por ellas. No prometer aislamiento entre procesos o servidores con alias diferentes.

## Validación

Pruebas positivas y de descarte con Vitest. Mantener la separación entre chat y diagramas de SPEC-187. Comparación de los encargos reales documentada en SPEC-193.
