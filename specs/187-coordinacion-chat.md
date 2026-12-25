# SPEC-187 · El coordinador decide en chat

## Requisitos y aceptación

**R187.1** [M23] En chat de escritorio y MCP desactivar las llamadas de IA de revisión y verificación del supervisor para todas las tandas, independientemente de los ajustes. Los diagramas guardados siguen aplicando su configuración. Mantener permisos, avisos deterministas, comprobaciones, controles de MCP y auditorías explícitas por especialistas.

**R187.2** [M23] El coordinador acepta al cerrar el encargo, solicita aclaración o delega correcciones según las entregas. No atribuirle una revisión independiente. Las tandas anticipadas pueden consumir contratos tipados válidos sin dar por aceptado el trabajo. Solo reanudar ante progreso sin bloqueos. Evitar repeticiones idénticas sin justificación aun antes del cierre, sin presentarlas como verificadas. Mantener separados los controles locales y comunicar solo el booleano positivo de R179.1 al coordinador.

**R187.3** [M23] Mostrar el origen de la aceptación en el chat y explicar en Ajustes el alcance del supervisor de diagramas. La memoria admite resultados de chat aceptados al cierre, con las reservas del usuario y los controles de privacidad y vigencia. Conservar lectura de historiales antiguos y distinguir el estado pendiente del cierre. Actualiza el alcance de R179.1 y los contratos de revisión de tandas anteriores.

**R187.4** [M23] El coordinador puede distribuir tareas distintas e independientes entre instancias del mismo perfil en una tanda. Mantener identificadores, entradas, actividad y resultados separados. Respetar límites de concurrencia y evitar duplicar una tarea idéntica. Una segunda opinión sigue exigiendo otro perfil.

## Validación

Probar el flujo completo de escritorio con supervisor activado en ajustes, recuperar registros en disco, verificar transferencia selectiva y comparar los mismos escenarios por MCP con SPEC-186. Exigir cero tokens del supervisor, el auditor pedido y las comprobaciones externas.

## Mediciones por MCP con Codex

Un ensayo por escenario y variante. La versión 182 es la referencia histórica. En 186 se probaron los cuatro cambios con supervisor y en 187 se repitieron los encargos con aceptación del coordinador. La duración comprende el encargo principal. La entrada total equivale a entrada sin caché más caché. Los tokens brutos también suman la salida.

| Encargo | Versión | Segundos | Brutos | Caché | Entrada sin caché | Salida | Sin caché + salida | Supervisor | Coordinador | Especialistas |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Logística | 182 | 109,763 | 88.939 | 33.690 | 50.932 | 4.317 | 55.249 | 42.223 | 18.355 | 28.361 |
| Logística | 186 | 99,986 | 88.426 | 33.683 | 50.374 | 4.369 | 54.743 | 41.662 | 18.108 | 28.656 |
| Logística | 187 | 57,402 | 45.912 | 10.693 | 32.516 | 2.703 | 35.219 | 0 | 17.493 | 28.419 |
| Oficio | 182 | 291,395 | 165.113 | 61.003 | 85.271 | 18.839 | 104.110 | 61.958 | 33.276 | 69.879 |
| Oficio | 186 | 272,424 | 169.503 | 65.943 | 85.157 | 18.403 | 103.560 | 60.445 | 39.133 | 69.925 |
| Oficio | 187 | 202,664 | 100.432 | 41.620 | 45.092 | 13.720 | 58.812 | 0 | 20.963 | 79.469 |

- En 186 el supervisor aprobó las seis tandas y las ocho entregas sin avisos. En 187 hubo tres tandas por encargo, dos anticipadas, dos decisiones del coordinador y una reanudación. Los cuatro especialistas por encargo incluyen una auditoría de solo lectura solicitada de forma explícita. No hubo intervención. En Oficio, el integrador necesitó tres turnos frente a dos y el coordinador dos decisiones frente a tres.
- Controles externos correctos en ambas variantes. El pedido dio 77.216 céntimos de total y 64.716 de saldo. Oficio superó 72 combinaciones de precios en cada ancho de 390 y 1440 píxeles, navegación por teclado y reinicio. El auditor hizo inspección estática. Los controles de Electron se ejecutaron después y no incluyen lector de pantalla.
- La memoria recuperó la preferencia actualizada y el saldo y mantuvo aislado el segundo proyecto. Cinco operaciones locales consumieron cero tokens. En Oficio se recuperaron los cuatro archivos, la conclusión de la auditoría y los límites de la comprobación. Las consultas posteriores consumieron 16.458 tokens en 186 y 16.436 en 187.
- Con consultas posteriores se pasó de 274.387 a 162.780 tokens brutos y de 163.241 a 98.947 de entrada sin caché más salida. La duración principal pasó de 372,410 a 260,066 segundos. Una sola muestra no permite atribuir todo el cambio a una intervención ni garantizar la misma calidad en otros encargos.
- Después de las mediciones se reforzaron los controles ante bloqueos y repetición, la extracción de dictámenes públicos y la instrucción para reutilizar un perfil en paralelo. La comprobación de esos ajustes es local, sin repetir llamadas reales. Una prueba de escritorio con proveedor simulado bloquea al primer implementador hasta que arranca el segundo, y comprueba por separado los resultados de cliente y servidor. No prueba dos escrituras simultáneas en una misma sesión MCP.
