# Specs

Desarrollo guiado por especificaciones: **ninguna funcionalidad se implementa sin una spec aprobada y ningún requisito se da por hecho sin un test que lo referencie.**

## Flujo
1. **Spec** (`Borrador` → `Aprobada`): propósito, requisitos numerados, escenarios.
2. **Tests** que citan el requisito en su nombre, p. ej. `it('[R3.2] ejecuta en paralelo…')`.
3. **Implementación** hasta que pasan.
4. **Estado** de la spec → `Implementada`.
5. Si cambia el comportamiento, se cambia **primero la spec** (y el test), luego el código.

## Formato de un requisito
`- **R<spec>.<n>** [M<hito>] Texto verificable.`
El hito indica cuándo debe estar cubierto por tests. `npm run spec:check` exige test para todos los requisitos del hito en curso (por defecto `M1,M2,M3,M3b,M4,M4c,M5a,M5b,…,M7b, M8a, M8b`, los hitos ya abordados; se cambia con `SPEC_MILESTONES=…`).

## Índice
| Spec | Título | Hito | Estado |
|---|---|---|---|
| [230](230-explorador-cambios.md) | Archivos y navegación por cambios | M25 | Implementada |
| [229](229-navegacion-lienzo.md) | Minimapa y navegación por bloqueos | M25 | Implementada |
| [228](228-explorador-memoria.md) | Explorador de memoria con procedencia y uso | M25 | Implementada |
| [227](227-historial-conversaciones.md) | Historial de conversaciones por proyecto | M25 | Implementada |
| [226](226-comparar-ejecuciones.md) | Comparar dos ejecuciones desde el historial | M25 | Implementada |
| [225](225-intervenciones-trabajos.md) | De Trabajos a la intervención pendiente | M25 | Implementada |
| [224](224-mapa-agentes.md) | Mapa de agentes y progreso del chat | M25 | Implementada |
| [223](223-consumo-decisiones.md) | Consumo por decisión del chat | M24 | Implementada |
| [222](222-validacion-diagrama.md) | Validación del diagrama con corrección directa | M24 | Implementada |
| [221](221-borradores-chat.md) | Borradores por proyecto y conversación | M24 | Implementada |
| [220](220-avisos-chat.md) | Avisos del chat al navegar | M24 | Implementada |
| [219](219-wiki-tecnica.md) | Wiki de uso e ingeniería | M23 | Implementada |
| [218](218-aritmetica-local.md) | Cálculo local exacto en chat | M23 | Implementada |
| [217](217-especialistas-con-datos.md) | Especialistas con datos completos en chat | M23 | Implementada |
| [216](216-costes-de-coordinacion.md) | Coste de las decisiones del coordinador | M23 | Implementada |
| [215](215-capacidades-distribuidas.md) | Capacidades distribuidas en chat | M23 | Implementada |
| [214](214-valor-contraste.md) | Valor de una segunda opinión en chat | M23 | Implementada |
| [213](213-revision-adaptativa.md) | Revisión adaptativa del chat | M23 | Implementada |
| [212](212-anticipacion-contratos.md) | Anticipación con contratos de origen | M23 | Implementada |
| [211](211-delegacion-proporcional.md) | Delegación proporcional | M23 | Implementada |
| [210](210-contrato-anticipado.md) | Contratos de salida inferidos | M23 | Implementada |
| [209](209-contexto-coordinador.md) | Contexto selectivo de coordinación | M23 | Implementada |
| [208](208-recuperacion-decision.md) | Recuperación de cierre prematuro | M23 | Implementada |
| [207](207-comparativa.md) | Comparación emparejada de Codex y chat | M23 | Implementada |
| [206](206-transferencia.md) | Transferencia a dominios nuevos | M23 | Implementada |
| [205](205-revision-profesional.md) | Revisión profesional y wiki | M23 | Implementada |
| [204](204-lectura-inicial.md) | Lectura inicial de entregas | M23 | Implementada |
| [203](203-contexto-codex.md) | Contexto mínimo de Codex en chat | M23 | Implementada |
| [202](202-calidad-adaptativa.md) | Evaluación adaptativa de calidad | M23 | Implementada |
| [201](201-continuidad-especialistas.md) | Continuidad acotada de especialistas | M23 | Implementada |
| [200](200-consulta-registro.md) | Consulta selectiva de registros | M23 | Implementada |
| [199](199-reservas-chat.md) | Riesgos y comprobaciones pendientes | M23 | Implementada |
| [198](198-contrato-especialista.md) | Contratos de salida por tarea | M23 | Implementada |
| [197](197-variabilidad.md) | Variabilidad de las mediciones | M23 | Implementada |
| [196](196-anticipacion-ampliada.md) | Planificación anticipada ampliada | M23 | Implementada |
| [195](195-entregas-concisas.md) | Entregas concisas | M23 | Implementada |
| [194](194-prefijo-estable.md) | Prefijo estable del coordinador | M23 | Implementada |
| [193](193-banco-orquestacion.md) | Banco de regresión de orquestación | M23 | Implementada |
| [192](192-evidencia-chat.md) | Evidencias por entrega | M23 | Implementada |
| [191](191-perfiles-chat.md) | Perfiles de ejecución | M23 | Implementada |
| [190](190-memoria-evolutiva.md) | Memoria de estrategias verificadas | M23 | Implementada |
| [189](189-recursos-chat.md) | Exclusión de recursos del chat | M23 | Implementada |
| [188](188-dependencias-chat.md) | Dependencias dentro de la tanda | M23 | Implementada |
| [187](187-coordinacion-chat.md) | El coordinador decide en chat | M23 | Implementada |
| [186](186-dictamen-memoria.md) | Dictamen y evidencias en memoria | M23 | Implementada |
| [185](185-operaciones-locales.md) | Operaciones locales verificables | M23 | Implementada |
| [184](184-hilo-coordinador.md) | Continuidad del coordinador | M23 | Implementada |
| [183](183-supervision-incremental.md) | Supervisión incremental por evidencia | M23 | Implementada |
| [182](182-escritura-agrupada.md) | Escrituras independientes en un turno | M23 | Implementada |
| [181](181-dispersion.md) | Comparación estadística de ejecuciones | M23 | Implementada |
| [180](180-contratos-compactos.md) | Contratos compactos sin pérdida | M23 | Implementada |
| [179](179-contraste-privado.md) | Contraste local de contexto privado | M23 | Implementada |
| [178](178-integracion-incremental.md) | Contexto incremental de integración | M23 | Implementada |
| [177](177-verificacion-paralela.md) | Verificación de tandas paralelas según riesgo | M23 | Implementada |
| [176](176-memoria-artefactos.md) | Memoria de archivos verificados | M23 | Implementada |
| [175](175-evidencia-paginada.md) | Reutilización de evidencias paginadas | M23 | Implementada |
| [174](174-lectura-auditoria.md) | Lectura independiente de fuentes | M23 | Implementada |
| [173](173-supervision-adaptativa.md) | Supervisión adaptativa de entregas parciales | M23 | Implementada |
| [172](172-agregados-exactos.md) | Agregados verificables | M23 | Implementada |
| [171](171-llamadas-evitables.md) | Decisiones independientes evitables | M23 | Implementada |
| [170](170-sesion-coordinador.md) | Sesión acotada del coordinador | M23 | Implementada |
| [169](169-coste-base-codex.md) | Medición del coste base de Codex | M23 | Implementada |
| [168](168-verificadores.md) | Comprobaciones deterministas de entregas | M23 | Implementada |
| [167](167-plan-anticipado.md) | Planificación anticipada | M23 | Implementada |
| [166](166-supervision-conjunta.md) | Supervisión conjunta de entregas independientes | M23 | Implementada |
| [165](165-banco-regresion.md) | Banco de regresión | M23 | Implementada |
| [164](164-coste-efectivo.md) | Coste efectivo | M23 | Implementada |
| [163](163-contexto-progresivo.md) | Contexto progresivo | M23 | Implementada |
| [162](162-dependencias.md) | Invalidación incremental | M23 | Implementada |
| [161](161-pruebas-persistentes.md) | Evidencias persistentes | M23 | Implementada |
| [160](160-revision-escalonada.md) | Cierre proporcional | M23 | Implementada |
| [159](159-riesgo.md) | Riesgo dinámico | M23 | Implementada |
| [158](158-ruta-local.md) | Respuesta local | M23 | Implementada |
| [157](157-contratos-verificables.md) | Contratos estructurados verificables | M23 | Implementada |
| [156](156-contexto-herramientas.md) | Contexto entre llamadas a herramientas | M23 | Implementada |
| [155](155-lecturas-solapadas.md) | Lecturas solapadas en Codex | M23 | Implementada |
| [154](154-contexto-coordinador.md) | Contexto proporcional del coordinador | M23 | Implementada |
| [153](153-vigencia-archivos.md) | Vigencia de recursos y resultados | M23 | Implementada |
| [152](152-vectores-locales.md) | Recuperación vectorial local | M23 | Implementada |
| [151](151-supervision-proporcional.md) | Supervisión proporcional | M23 | Implementada |
| [150](150-memoria-supervision.md) | Memoria de supervisión | M23 | Implementada |
| [149](149-memoria-estructurada.md) | Memoria estructurada de entregas | M23 | Implementada |
| [148](148-progreso-equivalente.md) | Progreso entre tandas | M23 | Implementada |
| [147](147-checkpoint-equipo.md) | Recuperación del equipo | M23 | Implementada |
| [146](146-revision-riesgo.md) | Supervisión según riesgo | M23 | Implementada |
| [145](145-estado-equipo.md) | Estado compartido del equipo | M23 | Implementada |
| [144](144-recuperacion-conceptual.md) | Recuperación por conceptos | M23 | Implementada |
| [143](143-memoria-versionada.md) | Memoria versionada del proyecto | M23 | Implementada |
| [142](142-progreso-contexto.md) | Progreso y recuperación de contexto | M23 | Implementada |
| [141](141-ponytail.md) | Ponytail y cierre comprobado | M23 | Implementada |
| [140](140-contexto-equipo.md) | Contexto de equipo | M23 | Implementada |
| [139](139-supervision-eficiente.md) | Confirmación dirigida y diagnóstico | M23 | Implementada |
| [138](138-web-reservas.md) | Prueba de web de reservas | M23 | Implementada |
| [137](137-consultas-compactas.md) | Consultas agrupadas y contexto compacto | M23 | Implementada |
| [136](136-eficiencia-chat.md) | Eficiencia del equipo y de Codex | M23 | Implementada |
| [135](135-presupuesto-opcional.md) | Presupuesto opcional en el chat | M23 | Implementada |
| [134](134-supervision-adaptativa.md) | Supervisión adaptativa y continuidad de Codex | M23 | Implementada |
| [133](133-chat-visual.md) | Seguimiento visual e intervención desde el chat | M23 | Implementada |
| [132](132-delegacion-adaptativa.md) | Delegación adaptativa en el chat | M23 | Implementada |
| [131](131-recuerdos.md) | Recuerdos automáticos de proyecto | M23 | Implementada |
| [130](130-consumo-chat.md) | Consumo de cada encargo del chat | M23 | Implementada |
| [129](129-consumo-codex.md) | Consumo de Codex y control de calidad | M23 | Implementada |
| [128](128-capacidades-mcp.md) | Delegación por capacidades y especialistas temporales | M23 | Implementada |
| [127](127-entregas-dirigidas.md) | Entregas dirigidas entre agentes | M23 | Implementada |
| [126](126-proyecto-sesiones.md) | Proyecto activo e historial del chat | M23 | Implementada |
| [125](125-chat-proyecto.md) | Chat del orquestador por proyecto | M23 | Implementada |
| [124](124-chat-visual.md) | Agentes y entregas visuales en el chat | M23 | Implementada |
| [123](123-contexto-chat.md) | Contexto dirigido desde el chat | M23 | Implementada |
| [122](122-supervisor-equipos.md) | Mensajes del supervisor en diagramas y chat | M23 | Implementada |
| [121](121-mcp-equipos.md) | Pruebas MCP de proyectos y equipos | M23 | Implementada |
| [120](120-equipo-en-vivo.md) | Equipo en vivo y reutilización | M23 | Implementada |
| [119](119-delegacion.md) | Delegación y comunicación | M23 | Implementada |
| [118](118-chat-autonomo.md) | Chat de orquestación | M23 | Implementada |
| [117](117-memoria-selectiva.md) | Memoria selectiva | M23 | Implementada |
| [116](116-registros.md) | Registros de ejecución | M23 | Implementada |
| [115](115-biblioteca-global.md) | Biblioteca y versiones | M23 | Implementada |
| [114](114-espacio-global.md) | Espacio global y proyectos | M23 | Implementada |
| [113](113-codex.md) | Codex en el escritorio | M21e | Implementada |
| [110](110-supervisor-preciso.md) | Supervisor preciso: marcar el diff incompleto (comandos y MCP), confirmar leyendo antes de dar un aviso grave, fuera de alcance solo con peso y el contexto de aislamiento y pasos anteriores | M21e | Implementada |
| [109](109-ahorro-de-tokens.md) | Ahorro de tokens: medir la escritura en caché y los turnos, continuar la sesión en los reintentos que lo permiten, dar al paso siguiente lo que cambió, quitar herramientas duplicadas o de escritura que sobran, recortar salidas largas, ordenar el prompt y escalonar las ramas para compartir caché, y un solo agente por defecto en el asistente | M21d | Implementada |
| [108](108-calidad-de-ejecuciones.md) | Calidad de las ejecuciones: la corrección llega a los pasos que dependen del corregido, las ramas en paralelo leen sus skills y la carpeta original, no se reanuda lo que llegó a la salida y el trabajo de las ramas de una ejecución cortada se rescata y se reutiliza al reanudar | M21c | Implementada |
| [106](106-que-decida-un-agente.md) | «Que decida un agente» en las preguntas del Supervisor: un agente Sonnet lee la memoria, el diagrama y lo que entregó el paso, decide y responde con su motivo, o devuelve la pregunta si no le toca | M21b | Implementada |
| [105](105-modo-desarrollador.md) | Modo desarrollador: un Observador (Sonnet) que mira cada ejecución entera, apunta fallos y mejoras con pruebas en un documento del proyecto y opina sobre las preguntas pendientes, sin escribir ni decidir nada | M21a | Implementada |
| [104](104-subdiagramas-en-vivo.md) | Ver por dentro un subdiagrama mientras se ejecuta: avance y pasos activos en el nodo, entrar en él con migas de pan, lista «Ahora mismo» con los pasos activos de todos los niveles, y copia de los subdiagramas usados en cada ejecución | M20a | Implementada |
| [107](107-ejecuciones-grandes.md) | Ejecuciones grandes: ramas aisladas en proyectos de Unity, autoría con pasos a la vez, huecos, recortes y reintento del Supervisor, comandos largos en Windows y tokens nuevos frente a releídos | M20b | Implementada |
| [100](100-imagenes-y-3d.md) | Imágenes y 3D en la ejecución: visor 3D (glb, gltf, obj, stl) con three.js bajo demanda, imágenes que devuelven las herramientas MCP en la transcripción, pestaña «Galería», pista a los agentes con MCP, y resumen visual en HTML hecho por un agente en la Salida | M19a–M19b | Parcial (M19a) |
| [099](099-revisiones-remotas.md) | Control de versiones, GitHub y GitLab: PR y MR con estado y comprobaciones en «Versiones», «Abrir PR» desde el visor y el asistente, conexión con `gh`/`glab` o con un token cifrado que solo viaja al servidor de origin | M18d | Implementada |
| [098](098-control-de-versiones.md) | Control de versiones: sección «Versiones» con ramas, grafo de commits y cambios sin guardar, qué trabajo creó cada rama y cada commit, acciones de git (rama, commit, subir, bajar, fusionar, apartar) con cerrojo mientras hay ejecuciones, y las mismas acciones para el asistente | M18c | Implementada |
| [097](097-guarda-de-rama.md) | Guarda de rama al ejecutar: campo «Rama de git» en «Ejecutar» (seguir o rama nueva, con cambios sin commit llevados o apartados), ramas protegidas, bloqueo con operaciones a medias, regla de la rama para cada agente con aviso si se sale, y `run.git` con el punto de partida | M18b | Implementada |
| [096](096-proyecto-en-una-carpeta.md) | El proyecto es la carpeta en la que se trabaja: `.orquestador` dentro de ella, sin carpeta de trabajo aparte, «Unir» para los proyectos antiguos (sin borrar nada) y la opción «Orquestador y git» para añadirlo al `.gitignore` | M18a | Implementada |
| [095](095-efectos-sin-retorno.md) | Los efectos de React no devuelven nada por accidente: el panel del Supervisor caía al cerrarse porque scrollIntoView devuelve una promesa en Chromium; efectos con cuerpo de bloque y un test que lo vigila | M17d | Implementada |
| [091](091-empaquetado.md) | Empaquetado y releases: instalador de Windows, AppImage de Linux y dmg de macOS con el binario de Claude dentro, datos migrados, avisos de terceros, prueba de humo y releases de GitHub con nombres fijos | M17a | Implementada |
| [094](094-seguridad-del-repositorio.md) | Seguridad del repositorio: solo el dueño aprueba los PR, a develop desde cualquier rama y a main solo desde develop, main y develop no se borran, y licencia MIT | M17b | Implementada |
| [093](093-paleta-por-carpetas.md) | La paleta del Diseñador por carpetas: skills, contextos y MCP agrupados como en Conocimiento, con carpetas que se pliegan y se recuerdan | M17c | Implementada |
| [092](092-rutas-completas-y-fin-del-paso.md) | Rutas completas y fin del paso: skills y contextos con su ruta absoluta (también pegados enteros), no buscar por todo el disco, y el paso termina con el resultado aunque quede algo en segundo plano | M17b | Implementada |
| [090](090-seguridad-tercera-parte.md) | Seguridad para la 1.0, tercera parte: «Solo lectura» sin rg --pre ni textconv de git, secretos conocidos ocultos en los registros y .gitignore de .orquestador, llavero de Linux, más protección contra cerrar el orquestador, IPC solo del marco principal, modo prueba sin terminales, blame con <datos> y skills sin enlaces que salen | M16i | Implementada |
| [089](089-seguridad-segunda-parte.md) | Seguridad para la 1.0, segunda parte: Bash con código en línea o subidas pregunta, nada toca los datos de la app, ajustes dañados vuelven a «Preguntar», secretos MCP sin pérdidas, CSP en las vistas previas y «Abrir fuera» sin ejecutables | M16h | Implementada |
| [088](088-confianza-en-el-proyecto.md) | Confianza en el proyecto: la configuración de Claude Code de un repositorio con hooks, env o helpers solo se carga si se confía en ella (decisión con huella en los datos de la app), y las aprobaciones de comprobaciones salen del repositorio | M16g | Implementada |
| [087](087-confinamiento-de-los-agentes.md) | Confinamiento de los agentes: carpetas protegidas como las ve Windows, secretos nunca, lecturas de fuera según el nivel y web por dominio | M16f | Implementada |
| [086](086-asistente-con-pestanas.md) | El asistente con pestañas: cada petición desde un botón abre su pestaña con su propio historial, los turnos siguen en segundo plano y las pestañas se guardan por proyecto en la carpeta de datos de la app | M16e | Implementada |
| [085](085-acciones-del-asistente-fiables.md) | Acciones del asistente fiables: quitar un paso reconecta la cadena, mensajes de «after» correctos y run_diagram valida y dice si arrancó | M16d | Implementada |
| [084](084-bucle-con-contexto.md) | El bucle conserva la petición y el criterio: cada agente del cuerpo recibe vuelta, criterio del evaluador, petición original y último motivo | M16c | Implementada |
| [083](083-tokens-de-cache.md) | Los tokens de caché cuentan: la entrada incluye lo leído y escrito en caché, y el límite de tokens lo mide | M16b | Implementada |
| [082](082-modo-prueba-mcp.md) | Modo prueba: la app arrancada con --test-mcp abre un MCP local (token, solo 127.0.0.1, datos aparte) con las acciones del asistente y herramientas para manejar la interfaz, abrir proyectos, responder diálogos, llamar a la API y esperar ejecuciones | M16a | Implementada |
| [081](081-decidir-con-contexto.md) | Decidir con contexto: el router con IA ve qué hay en cada opción y un criterio propio; quien revisa sin ser el destino del retorno escribe el VEREDICTO | M15l | Implementada |
| [080](080-sitio-en-el-flujo.md) | Su sitio en el flujo: cada paso sabe quién recibe su salida (agente, router, revisión, salida), si su tramo pasa por una revisión y en qué vuelta del bucle va, en el mensaje del usuario | M15k | Implementada |
| [079](079-no-matar-el-orquestador.md) | Un agente no puede cerrar el orquestador: matar por nombre electron, node, claude u orquestador se deniega con cualquier permiso | M15j | Implementada |
| [078](078-aprobaciones-en-modal.md) | Aprobaciones largas en un modal: confirmaciones y revisiones con quién pregunta siempre a la vista y «Aprobar» fijo abajo | M15i | Implementada |
| [077](077-gobierno-de-recursos.md) | Gobierno de recursos: límite global de agentes, enfriamiento compartido ante límites de uso, presupuesto con aviso y freno, pausa en la siguiente herramienta, tokens agrupados y métricas | M15h | Implementada |
| [076](076-memoria-del-proyecto.md) | Memoria del proyecto: convenciones, preferencias, lecciones y avisos falsos que propone la app y aprueba la persona, con índice en el prompt y herramienta de lectura; memoria propia de Claude Code apagada | M15g | Implementada |
| [075](075-supervisor-con-evidencia.md) | Supervisor con evidencia: comprobaciones deterministas, diff para la revisión, veredicto con gravedad, verificador con skill y calibración de avisos | M15f | Implementada |
| [074](074-ejecucion-duradera.md) | Ejecución duradera: reanudar reproduciendo los eventos por clave de paso (también bucles, decisiones y respuestas) y validar todo el árbol antes de empezar | M15e | Implementada |
| [073](073-ramas-aisladas-y-fusion.md) | Ramas en paralelo aisladas (worktree o copia desde el estado real de la carpeta), git de solo lectura dentro y fusión por líneas con conflictos que decide la persona | M15d | Implementada |
| [072](072-memoria-de-ejecucion-estructurada.md) | Memoria de la ejecución estructurada: bloques con procedencia y tope, relevancia por grafo, decisiones de la persona para todos y notas de los agentes | M15c | Implementada |
| [071](071-reintentos-con-contexto.md) | Reintentos con contexto: errores por tipo, jitter y `retry-after`, lo que el siguiente intento sabe del anterior, volver al punto de partida y decisiones reintentables | M15b | Implementada |
| [070](070-tiempos-limite-y-pasos-parados.md) | Tiempos límite y pasos parados: latido por inactividad, tiempo máximo por intento, bucle de herramientas y política para preguntas sin respuesta | M15a | Implementada |
| [069](069-conversacion-memoria-supervisor.md) | Mejoras visuales (4): conversación como chat con las herramientas agrupadas, memoria en tarjetas (también en la pestaña «Memoria») y Supervisor dentro del diagrama | M14 | Implementada |
| [068](068-panel-del-paso-y-scroll.md) | Mejoras visuales (3): panel del paso en ejecución con estado, pestañas Resumen · Conversación · Ficheros y plegado a una franja; barras de scroll finas en toda la app | M14 | Implementada |
| [067](067-ajustes-por-secciones.md) | Mejoras visuales (2): Ajustes con índice «General / Este proyecto», una sección cada vez, estado de Claude arriba, opciones en tarjetas y reglas junto a los permisos | M14 | Implementada |
| [066](066-mejoras-visuales.md) | Mejoras visuales (1): la ventana «Configurar» pasa a un índice con una sección cada vez, marcas de lo cambiado en el paso, «Editar el agente» dentro y pie con «Restablecer paso»; el lateral de cada nodo estrena cabecera con su tipo y secciones plegables | M14 | Implementada |
| [065](065-dar-por-bueno.md) | Lo que solo puede comprobar una persona termina como aviso, «Dar por bueno» una ejecución fallida (también el asistente, siempre con permiso) y «Hablar con el asistente» desde el aviso del final | M13 | Implementada |
| [064](064-configurar-agente-en-el-diagrama.md) | Configurar un agente desde el diagrama: doble clic o «Configurar…» abre una ventana con «Este paso» (los ajustes del lateral, en ancho) y «El agente» (su ficha, que vale en todos los diagramas) | M13 | Implementada |
| [063](063-correcciones-de-la-auditoria.md) | Correcciones de la auditoría del 07/11: el Supervisor ve principio y final de cada paso, memoria sin duplicados, motor fijo por ejecución, coste de las decisiones y textos que dicen lo que hace el motor | M13 | Implementada |
| [062](062-control-de-lo-pedido.md) | Control de lo pedido: un paso que no terminó lo suyo se detiene antes de cerrarse y pregunta, y el resultado final se compara con lo que pidió la persona | M12 | Implementada |
| [061](061-bandeja-y-avisos.md) | Bandeja del sistema y avisos de escritorio: cerrar deja la app en la bandeja, una sola instancia, y avisos cuando un agente necesita respuesta o acaba una ejecución | M12 | Implementada |
| [060](060-supervisor-de-ejecucion.md) | Supervisor de la ejecución: pieza interna que frena con reglas lo que se sale de los límites, revisa con un modelo barato y configurable si cada paso hizo lo pedido, y escribe la memoria que leen los agentes | M12 | Implementada |
| [059](059-repartir-entre-ramas.md) | Repartir el trabajo entre ramas en paralelo: el paso de origen divide su trabajo con `## Común` y `## Para <id>`, y cada rama recibe solo lo suyo | M8h | Implementada |
| [058](058-ramas-en-el-diagrama.md) | Ramas en el diagrama: los pasos de cada rama van rodeados con rayas amarillas, el nodo marca commit, push, PR y demás, y el resumen las destaca | M8g | Implementada |
| [057](057-crear-agente-por-pasos.md) | Crear un agente por pasos: bienvenida «¿Qué agente necesitas?» con ideas, el asistente redacta el primer borrador, cuatro pasos (qué hace, qué sabe, qué puede hacer, revisar) y una ficha por secciones para editar | M8g | Implementada |
| [056](056-arquitectura-hexagonal.md) | Arquitectura hexagonal con contextos (DDD ligero): matriz de dependencias comprobada, puertos en `core`, composición en `apps/desktop`, un handler por tipo de nodo, `RunCtx` y `RunService` repartidos, contrato y UI por contexto | M11a–M11d | Borrador |
| [055](055-cambios-por-comandos.md) | Archivos que cambian los comandos: un script o un build ejecutado con Bash también aparece en «Archivos» (con un comando, sin copia) | M8g | Implementada |
| [054](054-vista-previa-de-pasos.md) | Vista previa de lo que hace cada paso: fichas de archivos bajo cada nodo, tarjeta con la web, imagen o documento ya mostrados, ventana grande (escritorio/móvil, comparar, abrir fuera), copia por ejecución y miniaturas en la revisión humana | M8g | Implementada |
| [053](053-correcciones-guiadas.md) | Correcciones guiadas: revisión humana («Lo reviso yo») y «Pedir corrección» de una ejecución terminada; el asistente propone desde qué paso repetir | M8g | Implementada |
| [052](052-trabajos.md) | Trabajos: catálogo de diagramas para lanzar con una banda de estado (en marcha, te necesitan, en cola, terminadas), lanzar el mismo diagrama varias veces (a la vez o en cola), copia de lo que usa cada ejecución y un Diseñador que solo diseña | M8g | Implementada |
| [051](051-sin-preguntas.md) | Sin preguntas por defecto: «Sin preguntar nunca» por defecto (con migración), MCP y asistente sin «Permitir», rutas de Git Bash | M8g | Implementada |
| [050](050-claude-code-completo.md) | Claude Code completo: prompt de Claude Code, subagentes, `.claude`, «Sin preguntar nunca» como bypass y asistente sin límites | M8g | Implementada |
| [001](001-modelo-validacion.md) | Modelo y validación de diagramas | M1 | Implementada (M1) |
| [002](002-bus-eventos.md) | Bus de eventos y catálogo | M1 | Implementada (M1) |
| [003](003-ejecucion-grafo.md) | Ejecución del grafo | M1 | Implementada (M1) |
| [004](004-enrutado.md) | Enrutado (router) | M1 | Implementada (M1) |
| [005](005-bucles.md) | Bucles | M1 | Implementada (M1) |
| [006](006-subdiagramas.md) | Subdiagramas (plantillas como nodo) | M1 | Motor implementado (M1) |
| [007](007-control-ejecucion.md) | Control de ejecución: pausa, cancelación, presupuesto, reintentos | M1 | Implementada (M1) |
| [008](008-logs-trazabilidad.md) | Logs y trazabilidad | M1 / M2 / M4 | M1 y M2 implementados; M4 pendiente |
| [009](009-adapter-mock.md) | Contrato de AgentAdapter y MockAgent | M1 / M6 | M1 implementado; resto pendiente |
| [010](010-persistencia-proyecto.md) | Persistencia y estructura de proyecto | M2 | Implementada (M2) |
| [011](011-registro-biblioteca.md) | Registro de agentes, skills, contextos, MCP y biblioteca | M5 | Borrador |
| [012](012-importador.md) | Importador de paquetes | M5 | Borrador |
| [013](013-espacios-trabajo.md) | Espacios de trabajo aislados | M3b | Borrador |
| [014](014-editor-diagramas.md) | Editor de diagramas | M3 / M3c | Implementada (M3) |
| [015](015-vista-en-vivo.md) | Vista de ejecución en vivo | M4 / M4b | Implementada (M4) |
| [016](016-seguridad-auth.md) | Permisos, seguridad y autenticación | M4 / M6 | Borrador |
| [017](017-panel-resultados.md) | Panel de resultados | M4 / M4b | Implementada (M4) |
| [021](021-interfaz-visual.md) | Interfaz visual: temas, iconos y diseño | M4c | Implementada |
| [022](022-agentes-contextos.md) | Agentes y contextos del proyecto | M5a | Implementada (M6 en SPEC-027) |
| [023](023-ajustes.md) | Ajustes de la aplicación | M5a | Implementada (M6 en SPEC-027) |
| [024](024-skills.md) | Skills del proyecto | M5b | Implementada (M6 en SPEC-027) |
| [025](025-instalar-agentes.md) | Instalar agentes y skills desde carpeta o Zip | M5b | Implementada |
| [028](028-pantalla-inicio.md) | Pantalla de inicio y proyectos recientes | M6b | Implementada |
| [029](029-asistente.md) | Asistente en el panel derecho conectado a la app por MCP | M8c | Implementado |
| [030](030-mcp-por-agente.md) | Servidores MCP por agente: secretos cifrados, permiso por herramienta, prueba sin tokens; alta asistida por Claude, ámbito proyecto o app y terminal integrada | M8a, M8d | Implementado |
| [031](031-carpeta-de-trabajo.md) | Carpeta de trabajo, escritura de agentes y preguntas por chat | M6e/M6f | Parcial |
| [032](032-rediseno-ux.md) | Rediseño de uso: tarea por nodo, Claude en los campos, insertar en conexiones, rail global, biblioteca, carpeta del proyecto, Ejecuciones | M7a / M7b / M7c | M7a y M7b implementados |
| [033](033-conocimiento-y-subdiagramas.md) | Conocimiento por paso o por diagrama y diagramas dentro de diagramas | M8a | Implementado |
| [034](034-revision-con-retorno.md) | Revisión con retorno (bucle condicional dibujado) | M8b | Implementada |
| [035](035-pantalla-ejecuciones.md) | Pantalla Ejecuciones: submenú, historial y vista de una ejecución | M8b | Implementada |
| [037](037-nodo-transformar.md) | Nodo «Transformar»: datos a JSON con esquema, Markdown o texto, por reglas o con Claude | M8e | Implementada |
| [045](045-ficheros-cronograma-auditoria.md) | Ficheros de cada paso (también si se para), visor con cambios, cronograma con esperas y relato, y auditoría de la ejecución | M8f | Implementada |
| [048](048-ejecutar-modal-y-adjuntos.md) | Diálogo «Ejecutar» en un modal con pestañas (Ejecución / Entregable) y adjuntos en la entrada | M8g | Implementada |
| [046](046-entregable.md) | Entregable de la ejecución: qué se recibe al final (enlaces, resumen .md, JSON, secciones propias), aviso a los pasos finales y composición en la Salida | M8g | Implementada |
| [047](047-permisos-de-los-agentes.md) | Permisos de los agentes: Preguntar, Automático (solo pregunta borrar, salir de la carpeta o publicar fuera) y Sin preguntar nunca, en el proyecto y por agente (con Solo lectura); comandos sencillos sin preguntar | M8f | Implementada |
| [043](043-markdown-y-confirmar.md) | Resultados en Markdown y «Confirmar antes de terminar» por paso | M8f | Implementada |
| [042](042-inspector-de-conexiones.md) | Inspector de conexiones: qué se envió por un hilo y con qué contexto arrancó el agente | M8f | Implementada |
| [039](039-agentes-supervisados-e-iconos.md) | Agentes que preguntan antes de actuar (semáforo), mano levantada al preguntar e iconos de agente | M8f | Implementada |
| [038](038-asistente-y-mcp-ux.md) | Rediseño del asistente, alta de MCP guiada, biblioteca con carpetas, Spec Kit preinstalado y vistas de ejecución | M8f | Implementada |
| [036](036-conocimiento-obligatorio.md) | Conocimiento obligatorio (skills, contextos, MCP) y registro de uso | M9a | Implementada |
| [027](027-adaptador-claude.md) | Adaptador de Claude (motor real) | M6a | Implementada |
| [026](026-redactar-con-claude.md) | Redactar agentes, skills y contextos con Claude | M6c | Implementada |
| [020](020-servicio-ejecucion.md) | Servicio de ejecución | M4 | Implementada |
| [019](019-shell-escritorio.md) | Cáscara de escritorio (Electron), IPC y seguridad | M3 / M4 | Implementada (M3) |
| [018](018-preguntas-chat.md) | Preguntas de los agentes y chat en el nodo | M1 / M4 / M6 | M1 implementado; resto pendiente |
