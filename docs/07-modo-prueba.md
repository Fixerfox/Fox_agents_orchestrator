# Modo prueba: probar la app con un agente

El modo prueba arranca la app de escritorio con un servidor MCP local. Con él, Codex, Claude Code o cualquier cliente MCP compatible puede usar la app como una persona y comprobar que un cambio funciona de verdad. Lo define [SPEC-082](../specs/082-modo-prueba-mcp.md).

## Arrancar

```bash
npm run start:test
```

El comando compila la app y la abre con `--test-mcp`. Para usar otro puerto, añade `--test-mcp-port=<n>` (por defecto, 47321).

Si la terminal tiene `ELECTRON_RUN_AS_NODE=1` (pasa en algunas terminales integradas de VS Code), Electron arranca como Node y falla con «Cannot read properties of undefined (reading 'isPackaged')». En ese caso, arráncala sin esa variable: `env -u ELECTRON_RUN_AS_NODE npx electron apps/desktop --test-mcp`.

Al arrancar, la salida estándar muestra la dirección del servidor y dónde está el token:

```
[modo prueba] MCP en http://127.0.0.1:47321/mcp · token en …/Orquestador-test/test-mcp.json
```

Qué cambia respecto a la app normal:
- **Datos aparte.** El modo prueba usa la carpeta `Orquestador-test`: sus propios ajustes, clave, recientes y registros. Puede estar abierto a la vez que la app normal y empieza con el **motor simulado**, que no gasta tokens.
- **Título.** La ventana se llama «Orquestador · modo prueba».
- **Sin «Permitir».** Las acciones que normalmente piden «Permitir» (borrar, ejecutar…) se hacen sin preguntar.
- **Solo en desarrollo.** La app instalada ignora `--test-mcp`.

## Conectar Claude Code

El token está en `test-mcp.json` y no cambia entre arranques. Se registra una vez, con ámbito local (no se guarda en el repositorio):

```bash
claude mcp add --transport http orquestador-test http://127.0.0.1:47321/mcp --header "Authorization: Bearer <token>"
```

Después, en una sesión de Claude Code, las herramientas aparecen como `mcp__orquestador-test__*`.

## Probar proyectos y equipos con Codex o cualquier cliente MCP

En `team_status`, el campo `usage` desglosa el encargo actual por coordinación (`planner`), agentes (`agents`), supervisor (`supervisor`) y otras consultas (`other`). Cada fila informa de `inputTokens`, `cachedTokens` y `outputTokens`. La entrada ya incluye la lectura de caché. Los casos con inventario, pedido auditado y facturas de control se detallan en [Consumo y calidad con Codex](consumo-codex.md).

Ejecuta `npm run test:studio` desde la raíz para compilar y probar la aplicación de desarrollo. Requiere un escritorio gráfico. Arranca Electron con un perfil temporal vacío, usa el motor simulado y se conecta por HTTP al puerto local de esa instancia. El script lee el token de su propio perfil, crea dos proyectos de prueba y al salir elimina ese perfil. Para repetir solo las llamadas tras compilar, ejecuta `node scripts/test-studio-mcp.mjs`.

El comando mide 20 consultas por operación tras una de calentamiento. Informa de mediana, percentil 95 y bytes de texto de la respuesta. Los tiempos incluyen la comunicación HTTP local. El coste del modelo, el rendimiento de repositorios grandes y la calidad de la planificación real requieren otras pruebas.

En una sesión manual con `npm run start:test`, configura en el cliente MCP la URL y la autenticación Bearer del perfil de prueba. Mantén el secreto fuera del repositorio. Antes de usar un perfil ya existente, comprueba el motor configurado en Ajustes.

| Herramienta | Uso |
| --- | --- |
| `studio_overview` | Consulta proyectos abiertos, ejecuciones, versiones, configuración y recursos disponibles. |
| `studio_global`, `studio_switch` | Abre la biblioteca de la app o vuelve a un proyecto con su `id`. Usa `open_project` para crear uno. Guarda el diagrama antes de cambiar. |
| `studio_publish` | Publica una versión desde la biblioteca. |
| `studio_configure` | Envía la configuración completa del proyecto en `config`, con `context`, `version` y `roles`. La versión 0 sigue los cambios globales. |
| `studio_copy` | Copia un recurso por `kind` e `id`. El destino es global cuando `global` vale true. |
| `team_context` | Usa `scope` igual a `project` o `run` y, si procede, `agentId`. Sin `text` consulta. Con texto añade. Con `replace: true` sustituye y con texto vacío borra. Usa `chatId` para la conversación activa. |
| `team_start` | Envía un mensaje en `goal`. Con `chatId` continúa el chat seleccionado después de una respuesta. Por defecto utiliza el catálogo del proyecto y la política guiada. Si restringes `allowed` solicita aprobación por tanda salvo que elijas `mode`. Admite `rounds`, `depth`, `parallel` y `tokens`. |
| `team_history`, `team_select` | Lista las conversaciones del proyecto o selecciona una por `id`. No inicia tareas. |
| `team_status`, `team_wait` | Obtén el resumen inmediatamente o espera una decisión. Si cambia la conversación, la espera devuelve `changed`. |
| `team_reply` | Envía `text` al coordinador durante el trabajo o incluye `questionId` para contestar al agente que pregunta. Con `chatId` se rechaza el mensaje si el chat cambió. |
| `team_control` | Usa `action` con `approve`, `pause`, `resume` o `cancel`. |
| `run_records` | Consulta por `runId`, con filtro opcional `taskId`. Usa `next` como siguiente `offset` hasta que sea nulo. La página admite de 1 a 100 registros. |
| `team_save` | Guarda el flujo por `name` con destino `global` verdadero o falso. |

Para probar el circuito completo, ejecuta `npm run test:studio`. Arranca Electron con perfil y proyectos temporales y agentes simulados. Tras compilar, `node scripts/test-studio-mcp.mjs --codex` prueba una operación con Codex y `node scripts/test-studio-mcp.mjs --complex --contexts` compara la selección autónoma con un diagrama explícito. Ambas opciones reales usan la sesión local y consumen tokens.

El control por MCP actúa sobre el proyecto activo. Antes de aprobar, comprueba el proyecto y el identificador de conversación. Las acciones de datos se reflejan al volver a abrir el panel. El resumen omite el contenido de los registros y la paginación limita la respuesta al cliente. El proceso principal todavía reconstruye los registros desde los eventos de la ejecución al consultar cada página.

## Herramientas

| Herramienta | Para qué |
| --- | --- |
| `app_state` | Pantalla, proyecto, diagrama abierto, asistente y ejecuciones en marcha |
| `ui_snapshot` | Lo que hay en pantalla: títulos y elementos con su rol, nombre y estado |
| `ui_click`, `ui_type`, `ui_press`, `ui_wait` | Pulsar, escribir (también elegir en un selector), pulsar teclas y esperar a un texto |
| `screenshot` | Captura de la ventana |
| `open_project` | Abrir o crear (`create: true`) el proyecto de una carpeta |
| `queue_dialog` | Respuesta para el siguiente diálogo de archivos (`[]` lo cancela) |
| `call_api` | Cualquier método de la API de la interfaz, con sus validaciones |
| `wait_run` | Esperar a que una ejecución termine o pregunte |
| `logs`, `reload` | Errores de la consola de la interfaz y recargarla |
| `list_agents`, `create_agent`, `add_step`, `run_diagram`… | Las mismas acciones que el asistente de la app |

## Una sesión de prueba

1. `open_project` con `path: "C:/tmp/orq-prueba"` y `create: true`. Usa una carpeta de pruebas, no un proyecto real.
2. `create_agent` («Escritor»), `create_diagram` («Prueba») y `add_step` con el agente y una tarea.
3. `run_diagram` con una entrada y después `wait_run`: con el motor simulado termina enseguida.
4. `ui_click` en «Ejecuciones», `ui_snapshot` para ver la lista y `screenshot` para comprobar cómo se ve.
5. `logs` al final, para ver si la interfaz dio algún error.

Para verificar el reparto con Codex, ejecuta `npm run build:desktop` y luego `node scripts/test-studio-mcp.mjs --handoff`. Requiere una sesión de Codex y consume tokens. La prueba crea un proyecto temporal y un servidor local de inventario con datos ficticios. Comprueba qué especialista se eligió, que hubo una llamada correcta y que el lote aleatorio no llegó a la petición de Facturación. El resultado esperado es 37 × 3 = 111. La variante `--complex --contexts` compara la ejecución por chat y por diagrama con tres especialistas y contexto dirigido. Para probar sin proveedor usa `npm run test:studio`.

Para probar con Claude de verdad, cambia el motor en Ajustes (`ui_click` en «Ajustes») o con `call_api` (`saveSettings`). Gasta tokens.

## Seguridad
- El servidor escucha solo en `127.0.0.1` y exige el token.
- Rechaza cualquier petición que traiga cabecera `Origin`, así que ninguna web abierta en el navegador puede llamarlo.
- No arranca en la app instalada y nunca toca los datos de la app normal.

## Comprobar la memoria entre chats

La herramienta `project_recall` muestra los recuerdos automáticos del proyecto actual, sus orígenes y el estado de la captura. La prueba simulada `npm run test:studio` comprueba el guardado. Con el escritorio ya compilado, `node scripts/test-studio-mcp.mjs --recall` abre tres chats con Codex real en un proyecto temporal y consume tokens. Guarda un color aleatorio, comprueba que un segundo chat lo recupera, borra el recuerdo y verifica que el tercero desconoce el color.

## Probar la delegación adaptativa

`team_start` acepta `simpleModel` y `complexModel` del motor activo. En `team_status` y `team_wait` se puede consultar el modelo efectivo de cada tarea. Los campos opcionales `difficulty`, `rationale`, `reviewOf` y `retryOf` describen su dificultad, motivo, entrega contrastada o intento sustituido.

Tras compilar el escritorio, `node scripts/test-studio-mcp.mjs --strategy` comprueba una respuesta directa y un cálculo contrastado por dos especialistas. Se verifica el resultado de ambos y las revisiones del supervisor. Puedes añadir `--simple-model=gpt-5.4-mini` para comprobar una asignación concreta si tu cuenta dispone del modelo. Si el proveedor rechaza ese modelo, la prueba exige que conste en el campo `unavailableModels` de la tanda, que el reintento identifique la tarea fallida y que los dos especialistas acierten con su modelo de base. La prueba usa Codex real y consume tokens. La suite simulada reproduce fallos, cancelaciones y discrepancias sin consultar al proveedor.

## Intervenir en una tarea del chat

Consulta `team_status` y usa el identificador de conversación, el `runId` de la última tanda y el identificador de una tarea en fase `working` o `tool`. Envía `team_guide` con `chatId`, `runId`, `taskId` y `text`. Comprueba en `rounds[].guidance` la transición de `pending` a `sent` con la secuencia del evento de petición. Si no se confirma el envío al finalizar, figurará como `unsent`. Las preguntas se contestan mediante `team_reply`.

En `team_start` omite `tokens` para trabajar sin límite de tokens. Un valor numérico activa el tope por encargo. El consumo se consulta con `team_status` en ambos casos. El contador de consumo `tokens` es independiente de la configuración opcional `limits.tokens`.
