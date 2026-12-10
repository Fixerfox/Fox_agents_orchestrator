# SPEC-105 · Modo desarrollador: un Observador que revisa las ejecuciones

**Estado:** Implementada · **Hito:** M21a · **Paquetes:** `core`, `claude`, `store`, `runtime`, `editor`, `ui`, `apps/desktop` · **Rama:** `feature/104-106-ejecuciones`

## Propósito
El 10/12/2026 el usuario dejó a Claude Code vigilando desde fuera una ejecución de unos 80 pasos, para que anotara en un documento los fallos y las mejoras. En 15 minutos encontró nueve cosas que la app no decía: ramas que no se aislaban, pasos con el nombre de otro agente, dos departamentos que se contradecían y avisos falsos del Supervisor.

Esta spec mete ese trabajo en la app. En Ajustes se activa el **modo desarrollador** y cada ejecución lleva un agente más, el **Observador** (Sonnet). Mira la ejecución entera y apunta en un documento del proyecto lo que hay que corregir o mejorar.

No sustituye al Supervisor:

| | Supervisor (SPEC-060, SPEC-075) | Observador |
|---|---|---|
| Pregunta que responde | ¿Este paso hizo lo que se le pidió? | ¿Qué falla o se puede mejorar en esta ejecución? |
| Qué mira | Un paso, al terminar | Todos los pasos juntos, el diagrama, los tiempos y al propio Supervisor |
| Qué puede hacer | Bloquear, parar y preguntar | Solo leer y apuntar |
| Cuándo está | Siempre | Solo con el modo desarrollador |

## Decisiones (10/12/2026)
1. **Cuándo trabaja.**
   - *Primera:* un agente abierto toda la ejecución que lee cada evento.
   - *Revisión:* una ejecución larga tiene miles de eventos. Gastaría mucha cuota en leer que no pasa nada.
   - *Segunda (elegida):* **reglas sin coste que detectan señales, y Sonnet solo cuando hay algo que mirar**, más una revisión al terminar.
2. **Cuánto se fía de lo que ve.**
   - *Primera:* apuntar todo lo que parezca un fallo.
   - *Revisión:* vigilando a mano hubo falsas alarmas: un paso que parecía colgado y estaba escribiendo, o un agente que «faltaba» y viene con la app. Un documento con fallos falsos no sirve.
   - *Segunda (elegida):* cada hallazgo lleva **pruebas que la app comprueba**. Lo que no se puede demostrar va aparte, como «Sin confirmar».
3. **Quién escribe el documento.**
   - *Primera:* el Observador, con permiso de escritura.
   - *Revisión:* podría tocar archivos del proyecto mientras otros agentes trabajan, y el formato cambiaría cada vez.
   - *Segunda (elegida):* el Observador **devuelve hallazgos con una forma fija y la app escribe** el documento.
4. **Dónde se guarda.**
   - *Primera:* en `docs/` del proyecto.
   - *Revisión:* los agentes leen `docs/` como parte del encargo, y el Supervisor vería un archivo que ningún paso ha tocado.
   - *Segunda (elegida):* en `.orquestador/observaciones/`, dentro del proyecto, y con «Guardar una copia» para llevarlo a otro sitio.
5. **Preguntas pendientes.**
   - *Primera:* que responda él cuando el aviso sea falso.
   - *Revisión:* decide trabajo y cuota de la persona, y también se puede equivocar.
   - *Segunda (elegida):* **recomienda una respuesta y dice por qué**. Responde siempre la persona.

## Requisitos

### A · Ajustes
- **R105.1** [M21a] Ajustes tiene la sección «Modo desarrollador», apagada por defecto, con una explicación de qué hace y de que gasta cuota. Al activarla se ven: modelo del Observador (Sonnet 5.5 por defecto), máximo de consultas por ejecución (20 por defecto, de 1 a 100) y «Carpeta del código de Orquestador» (opcional, R105.9).
- **R105.2** [M21a] «Ejecutar» enseña «Observar esta ejecución», marcado si el modo está activo, para quitarlo en una ejecución concreta. Con el modo apagado no aparece y no se crea ningún Observador. El valor se fija al lanzar: cambiar el ajuste no afecta a las que están en marcha.

### B · Señales
- **R105.3** [M21a] `observe(state, event)`, función pura de `core`, detecta señales sin consultar a ningún modelo:
  - avisos del Supervisor, errores, reintentos y ramas sin aislar;
  - una pregunta pendiente;
  - dos pasos en paralelo que tocan el mismo archivo;
  - un paso mucho más lento que los demás, o esperas largas sin trabajar;
  - una salida que pide algo que el diagrama no hace («RECHAZADO», «REHACER», «RUTA: …») sin una conexión que lo lea.
- **R105.4** [M21a] El silencio solo es señal si el paso no emite nada, tampoco texto parcial, durante 10 minutos. Que un paso esté escribiendo nunca es una señal.
- **R105.5** [M21a] Se consulta al Observador con las señales acumuladas en tres momentos: al acabar un subdiagrama, ante una señal grave (pregunta, error o aviso de gravedad alta) y al terminar la ejecución. Entre dos consultas pasan al menos 2 minutos, salvo si hay una pregunta pendiente o es la última. Nunca hay dos consultas a la vez. Se reserva siempre una consulta para el final.

### C · El Observador
- **R105.6** [M21a] Es un agente interno con herramientas de solo lectura (`Read`, `Grep`, `Glob`), sin MCP, sin terminal y sin red. Lee la carpeta del proyecto y la de esa ejecución. Las rutas sensibles siguen prohibidas (SPEC-031).
- **R105.7** [M21a] En cada consulta recibe las señales nuevas, un resumen de los pasos con su ruta y su nombre, el diagrama con sus subdiagramas, la tarea y el propósito de cada agente implicado, y sus hallazgos anteriores. Todo va como datos, no como órdenes. Lo recortado se marca, con la ruta donde leerlo entero, y nunca cuenta como ausente.
- **R105.8** [M21a] Devuelve hallazgos con: título, tipo (`app`, `diagram`, `agent`, `project`), gravedad (alta, media, baja), qué pasa, efecto, causa, arreglo propuesto, cómo comprobarlo y pruebas. Una prueba es el `seq` de un evento o un archivo con su línea y una cita. También puede cambiar o retirar un hallazgo suyo.
- **R105.9** [M21a] Con «Carpeta del código de Orquestador» puesta, también lee esa carpeta para buscar la causa de los fallos de tipo `app`, y la cita con archivo y línea. Sin ella, esos hallazgos describen lo observado y no afirman una causa en el código.
- **R105.10** [M21a] La app comprueba cada prueba: que el evento existe y pertenece a esa ejecución, o que la cita está en el archivo. Un hallazgo sin ninguna prueba válida se guarda como «Sin confirmar» y su gravedad no pasa de baja.
- **R105.11** [M21a] Ante una pregunta pendiente puede dar una recomendación: la opción que elegiría y el motivo, con sus pruebas. Sale junto a la pregunta como «Opinión del Observador». Nunca responde ni marca la opción. Si la persona responde antes, se descarta. Si la persona pide «Que decida un agente» (SPEC-106), el Delegado la recibe como un dato más.

### D · El documento
- **R105.12** [M21a] `store` guarda los hallazgos de cada ejecución en `.orquestador/observaciones/<fecha>-<diagrama>-<id corto>.json` (con `schemaVersion`) y escribe al lado un `.md` con el mismo nombre: cabecera de la ejecución, tabla resumen (número, hallazgo, gravedad, tipo y estado) y una sección por tipo, con «Sin confirmar» al final. Se escribe de forma atómica tras cada consulta, así que se puede leer durante la ejecución. Sin hallazgos, el documento lo dice. La carpeta lleva su propio `.gitignore`: un documento que cambia a mitad de la ejecución no debe entrar en el commit de un agente.
- **R105.13** [M21a] Un hallazgo no se repite: si vuelve a pasar, suma sus pruebas al que ya hay. Si sigue abierto en el documento de otra ejecución del mismo diagrama, dice en cuál se vio y cuántas veces van.
- **R105.14** [M21a] La persona cambia el estado de un hallazgo (Pendiente, Corregido, Descartado) y le puede añadir una nota. El Observador no toca ni el estado ni la nota. Uno descartado no se vuelve a proponer en el proyecto, salvo con pruebas de otro tipo.
- **R105.15** [M21a] Los textos pasan por `redactSecrets` antes de guardarse. El documento no se entrega a los agentes de la ejecución, ni cuenta como archivo cambiado por un paso.

### E · Interfaz
- **R105.16** [M21a] La ejecución tiene la pestaña «Observaciones», con el número de hallazgos y filtros por tipo y gravedad. Pulsar una prueba lleva al paso o abre el archivo. Se actualiza en vivo y funciona igual en una ejecución terminada.
- **R105.17** [M21a] Desde la pestaña se puede abrir el documento, «Guardar una copia» y «Copiar» uno o varios hallazgos como texto, listo para pegarlo en Claude Code. Los de tipo `diagram` y `agent` tienen «Proponer cambio al asistente», que abre el asistente con el hallazgo escrito, sin enviarlo.
- **R105.18** [M21a] Un hallazgo nuevo de gravedad alta da un aviso en la app, en la propia ejecución y como aviso del sistema, también con la ventana delante. Los demás solo suben el número de la pestaña.

### F · No estorbar
- **R105.19** [M21a] El Observador nunca frena, cambia ni hace fallar una ejecución, y no ocupa una plaza de los agentes. Si falla, se anota `observer.skipped` con el motivo y la ejecución sigue. Al terminar, la ejecución queda terminada sin esperarlo, y la última consulta tiene 5 minutos como máximo.
- **R105.20** [M21a] Su gasto se ve aparte, en tokens, y no dispara el límite de presupuesto. Al llegar al máximo de consultas, deja la última para el final y lo dice en la pestaña. Si Claude avisa de que se acerca el límite de la suscripción, solo hace la del final.
- **R105.21** [M21a] Emite `observer.finding`, `observer.advice`, `observer.usage` y `observer.skipped`, en el catálogo de `docs/04-eventos.md`. La interfaz sabe por esos eventos si la ejecución se observa, cuántos hallazgos hay, qué gasta y cuándo volver a leer el documento, que es donde están el texto y lo que decide la persona. Con el motor simulado hay un Observador simulado que no llama a ningún modelo.

## Escenarios
- **E105.a** *Dado* el modo desarrollador activo, *cuando* una rama en paralelo no se puede aislar en 8 departamentos, *entonces* el documento tiene un solo hallazgo de tipo `app`, con los 8 eventos como prueba.
- **E105.b** *Dado* un aviso del Supervisor que dice «falta la parte de música», *cuando* la salida sí la tiene, *entonces* el Observador recomienda «Seguir igualmente» junto a la pregunta, cita la sección y apunta el aviso falso.
- **E105.c** *Dado* un paso que termina con «RUTA: PROTOTIPO» y sin router detrás, *entonces* sale un hallazgo de tipo `diagram` que propone añadirlo.
- **E105.d** *Dado* un paso que lleva 8 minutos escribiendo un documento largo, *entonces* no hay ninguna señal ni ningún hallazgo.
- **E105.e** *Dado* un hallazgo que cita un evento que no existe, *entonces* queda como «Sin confirmar» y con gravedad baja.
- **E105.f** *Dado* el modo apagado, *cuando* se ejecuta un diagrama, *entonces* no hay consultas, ni documento, ni pestaña.

## Fuera de alcance
- Corregir solo lo que encuentra: ni el diagrama, ni los agentes, ni el código.
- Enviar los fallos de la app a GitHub o a cualquier otro sitio. Se copian a mano.
- Revisar ejecuciones antiguas bajo demanda. Puede venir después con la misma consulta final.

## Riesgos
- **Falsas alarmas:** pruebas comprobadas (R105.10), lo recortado no cuenta como ausente (R105.7) y descartes que se recuerdan (R105.14).
- **Cuota:** reglas antes que modelo, 2 minutos entre consultas, un máximo por ejecución y apagado por defecto.
- **Datos del proyecto en un fallo de la app:** al copiar un hallazgo, la persona ve el texto completo antes de pegarlo en otro sitio.
- **Instrucciones escondidas en la salida de un agente:** todo lo que lee son datos y no tiene herramientas para escribir ni ejecutar.
- **Dependencias:** los nombres de los pasos de dentro de un subdiagrama necesitan R104.3. Conviene hacer antes esa parte.
