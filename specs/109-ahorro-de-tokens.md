# SPEC-109 · Ahorro de tokens: medir, continuar la sesión, dar los cambios, quitar lo que sobra, aprovechar la caché y no dividir lo que cabe en una sesión

**Estado:** Implementada · **Hito:** M21d · **Paquetes:** `core`, `claude`, `editor`, `ui` · **Rama:** `feature/109-ahorro-de-tokens`

## Propósito
Gastar menos cuota en cada ejecución sin perder calidad. La mayor parte se consigue cambiando el motor. El bloque G cambia cómo propone diagramas el asistente.

Datos de partida, de una ejecución real de 6 agentes sobre un repositorio de plantillas CI/CD:
- **Entrada:** 2,98 M tokens. El 88 % (2,63 M) se leyó de la caché; lo nuevo fueron 0,35 M. Salida: 0,06 M.
- **Supervisor:** el 2 % del total.
- **Entrada de cada paso:** de 4.000 a 7.000 caracteres.
- **Dónde está el gasto:** en los **turnos × contexto por turno**. Un solo paso hizo unas 18 llamadas a herramientas y releyó de media unos 47.000 tokens en cada turno: 887.000 en total.

De ahí salen las palancas del motor:
1. Cada intento abre una sesión nueva. Pasa en los reintentos, las rondas de «Confirmar», el «Repetir el paso» del Supervisor y las vueltas de un bucle. El agente vuelve a explorar y a leer lo que ya tenía en contexto.
2. El paso siguiente recibe solo los nombres de los archivos y gasta turnos en orientarse (`ls`, `find`, leer archivos enteros).
3. Las definiciones de herramientas van en cada turno, también las de MCP que duplican las propias. Además, lo que escribe un MCP de archivos no entra en el diff que revisa el Supervisor, y eso da falsas alarmas.
4. La escritura en caché, la parte cara (1,25× la entrada), se suma a la «entrada» y no se ve por separado. Sin ese dato no se puede comprobar ningún ahorro.

Mediciones del 12/12 con tareas pequeñas (anotadas en el borrador de la tarea rápida):
- El mismo paso costó 0,115 $ con la caché fría y 0,073 $ con la caché templada: un 36 % menos.
- En tareas que un agente resuelve de una pasada, el diagrama con varios pasos costó entre un 53 % y un 186 % más, sin mejorar la calidad.
- El reparto en paralelo fue 1,8 veces más rápido y un 58 % más caro.
- Continuar la sesión para corregir el propio trabajo: la segunda ronda costó un 52 % menos (0,137 $ frente a 0,286 $), tardó un 35 % menos y dio la misma calidad (132 de 132 casos ocultos). Límites: sesión corta, dos réplicas y un solo escenario. La prueba se hizo con `--fork-session`.
- En la web «Huellas», el diagrama de 5 agentes con skills ganó en lo visual (8 frente a 6) y en usabilidad (8 frente a 7), a 2,3 veces el coste.

## Decisiones (12/12/2026)
1. **Qué hacer en cada repetición de un paso.**
   - *Primera:* continuar siempre la sesión.
   - *Revisión:* si el paso se cortó por repetir la misma acción o por inactividad, el problema está en ese contexto, y continuarlo lo repetiría. Con un contexto enorme, cada turno cuesta mucho y la calidad baja. Si la carpeta o el modelo cambian, la caché no sirve y el agente trabajaría con rutas viejas.
   - *Segunda:* continuar cuando el contexto sigue sirviendo y empezar de cero cuando el problema está en él. Empezar de cero nunca es a ciegas: lleva el resumen del intento anterior (R71.8).
   - *Revisión de la segunda:* una sesión continuada arrastra los errores del intento anterior, y el modelo puede tomarlos como el camino a seguir (anclaje). Por eso SPEC-071 da un resumen curado y no el historial. Además, un revisor que continúa una sesión ya no es una segunda opinión.
   - *Tercera (elegida):* el autor continúa su sesión al corregir su propio trabajo, que es lo medido: un 52 % menos de coste y la misma calidad (ver mediciones, con sus límites). Quien juzga no continúa: los agentes de solo lectura (QA, revisores) empiezan de cero al juzgar otra vez. El Supervisor, los evaluadores y los routers no tienen sesión que continuar. Si algo falla en el propio contexto (bucle, inactividad, contexto grande), de cero con el resumen. Las cifras de R109.3 permiten vigilar si la continuación arrastra errores.
2. **Qué cambios se dan al paso siguiente.**
   - *Primera:* el diff entero.
   - *Revisión:* un paso que reescribe 40 archivos llenaría el contexto de todos los que vienen detrás.
   - *Segunda (elegida):* la lista de archivos con qué les pasó y un diff recortado con tope total. El recorte conserva los títulos y las firmas de lo omitido (`clipOutline`, R107.9).
3. **MCP que duplican herramientas propias.**
   - *Primera:* quitarlos siempre.
   - *Revisión:* alguien puede necesitarlos de verdad, por ejemplo para escribir fuera de la carpeta con permisos propios.
   - *Segunda (elegida):* por defecto no se cargan sus herramientas duplicadas y la ficha del agente lo avisa. Se pueden mantener con una opción. Y lo que escriban dentro de la carpeta se registra igual que con Edit y Write.
4. **Cuándo repartir en varios agentes.**
   - *Primera:* que el asistente reparta por especialidades, como hasta ahora.
   - *Revisión:* en tareas de una pasada, repartir cuesta entre un 53 % y un 186 % más sin mejorar la calidad. Cada agente vuelve a cargar su contexto y a leer lo que hicieron los demás.
   - *Segunda (elegida):* un solo agente por defecto. Se reparte solo con un motivo de la lista de R109.21, y la propuesta dice cuál.
5. **Escalonar las ramas en paralelo.**
   - *Primera:* arrancarlas siempre a la vez.
   - *Revisión:* si arrancan a la vez con el mismo prefijo, todas escriben caché, que es la parte cara. Esperar a la primera retrasa unos segundos.
   - *Segunda (elegida):* la primera rama arranca y las demás esperan a su primera respuesta, con un máximo de 10 segundos. Solo se hace si las ramas comparten prefijo, comprobado con los datos del bloque A: si no lo comparten, esperar no ahorra nada.
6. **Prompt propio en vez del de Claude Code.** Queda fuera: ahorraría por turno, pero se perdería calidad en el trabajo de los agentes.
7. **Orden de trabajo.** Primero medir (A). Luego el registro de lo que escriben los MCP (R109.14), porque corrige un fallo. Después un solo agente por defecto (G), que es lo que más ahorra y no toca el motor. Siguen continuar la sesión (B), los cambios para el paso siguiente (C), las herramientas (D), las salidas largas (E) y la caché (F). Cada bloque se comprueba con una ejecución real y las cifras de A.

## Requisitos

### A · Medir
- **R109.1** [M21d] `agent.usage` separa `cacheWriteTokens` (`cache_creation_input_tokens`) de `cachedTokens` (lectura). `inputTokens` sigue siendo el total, para que el límite de tokens no cambie (R83.3).
- **R109.2** [M21d] El resumen de la ejecución y el de cada paso enseñan los tokens nuevos, los escritos en caché y los releídos. Cada paso enseña además sus turnos y el contexto medio por turno, a partir del `context_tokens` del SDK.
- **R109.3** [M21d] El resumen cuenta cuántos intentos continuaron su sesión y cuántos empezaron de cero, con el motivo de cada uno.

### B · Continuar la sesión
- **R109.4** [M21d] Cada intento de un paso de agente guarda el id de su sesión, la carpeta y el modelo. Van en un evento nuevo, `agent.session`, que no lleva el contenido de la sesión. Las sesiones de los pasos de agente se guardan (`persistSession`), como hace Claude Code en `~/.claude`, para poder continuarlas; antes no se guardaban.
- **R109.5** [M21d] El autor de un paso continúa la sesión de su intento anterior (`resume`) al corregir su propio trabajo. Se envía solo lo nuevo:

  | Por qué se repite | Lo que se envía |
  |---|---|
  | Error temporal (red, sobrecarga) | «Continúa donde lo dejaste» |
  | No usó lo obligatorio | Lo que le faltó usar |
  | Fallaron las comprobaciones del paso | El error de la comprobación |
  | El Supervisor pide «Repetir el paso» | El hallazgo del Supervisor |
  | «Confirmar» con cambios | Lo que pide el usuario |
  | Vuelta de un bucle, en el mismo paso | Lo que llega en esa vuelta (el informe de QA) |
  | La memoria de la ejecución cambió desde el último turno | Lo añadido, además de lo anterior |

  Quedan fuera los que juzgan, que deben hacerlo con ojos limpios:
  - Un agente de solo lectura (QA, revisor) solo continúa tras un error temporal o un cierre de la app. Al juzgar otra vez (otra vuelta, otro intento por lo que sea) empieza de cero.
  - El Supervisor, los evaluadores y los routers nunca continúan una sesión: cada decisión es una consulta nueva.
  - Una sesión es siempre de un solo paso: un paso nunca continúa la de otro.

- **R109.6** [M21d] Estas repeticiones empiezan una sesión nueva, con el resumen curado del intento anterior (R71.8), para que no arrastre sus callejones sin salida:
  - Un agente de solo lectura que vuelve a juzgar (R109.5).
  - Se cortó por repetir la misma acción o por inactividad.
  - El contexto de la sesión pasa del 60 % de la ventana del modelo.
  - Cambió la carpeta de trabajo (otro espacio aislado) o el modelo.
  - Ya lleva 3 continuaciones seguidas.
  - Es una corrección pedida en otra ejecución (R53).
  - La sesión ya no existe o no se puede abrir. En ese caso, no cuenta como intento fallido.
- **R109.7** [M21d] Al reanudar tras un cierre de la app (R74.5), el paso cortado continúa su sesión si sigue existiendo y la carpeta es la misma. Si no, empieza de cero como hoy.
- **R109.8** [M21d] Ante un error de límite de uso, se espera lo que pide el servicio sin gastar los intentos normales (R71.5, R77.4), y después el intento continúa su sesión en vez de empezar de cero.
- **R109.23** [M21d] Al continuar una sesión, el gasto de la ronda anterior no se cuenta dos veces. Si el total que da el SDK al terminar incluye lo de la sesión anterior, se resta lo ya contado antes de sumarlo al presupuesto y a las métricas:
  - Se sabe comparando el total con el uso de cada llamada de esta ronda, que el SDK da mensaje a mensaje.
  - Si no hay con qué comparar, no se resta nada: contar de más para antes, contar de menos deja gastar de más.
  - En la ejecución queda también el total tal como lo dio el SDK (`reported`).
  - Se observó con `--fork-session`. Hay que confirmar con una ejecución real si pasa igual con `resume` a secas. La regla funciona en los dos casos.
- **R109.9** [M21d] La transcripción del paso dice si el intento continúa la sesión del intento N o empieza de cero, y por qué (`agent.request` con `continued` y `freshReason`).

### C · Lo que cambió, para el paso siguiente
- **R109.10** [M21d] La entrada de un paso añade «Cambios de los pasos anteriores», con los archivos que tocaron los pasos de los que recibe:
  - De cada archivo: ruta, si se creó o se modificó, y las líneas añadidas y quitadas.
  - Un diff recortado con `clipOutline`, con un tope total de 8.000 caracteres.
  - Los archivos de «autor sin confirmar» (R107.6) van aparte y sin diff.
  - Los pasos de los que recibe son los anteriores directos, saltando routers, transformaciones y revisiones. Un subdiagrama o un bucle cuenta con lo que tocó dentro.
  - Sin una fuente de diff (el motor simulado) no se añade el bloque: la lista de archivos ya llega en la entrada.
- **R109.11** [M21d] El prompt de los pasos pide:
  - no volver a explorar lo que ya se le da;
  - leer solo lo que necesite;
  - juntar varias lecturas en un mismo turno;
  - y juntar los comandos relacionados en una sola llamada a Bash.

### D · Herramientas
- **R109.12** [M21d] Un servidor MCP cuyas herramientas duplican las propias de lectura y escritura de archivos se reconoce por los nombres de sus herramientas (`read_file`, `write_file`, `edit_file`, `list_directory`…). Por defecto, el motor no ofrece esas herramientas al agente. La ficha del agente y el asistente avisan, y una opción del agente las mantiene.
- **R109.13** [M21d] Un paso que no puede escribir no recibe en su lista las herramientas de escritura: agentes de solo lectura, routers, evaluadores y el Supervisor.
- **R109.14** [M21d] Lo que una herramienta MCP escribe dentro de la carpeta de trabajo se registra como lo de Edit y Write: `file.produced`, autoría y diff para el Supervisor. Se hace con la foto de antes y después, como en los comandos (R55.2).

### E · Salidas largas
- **R109.15** [M21d] La salida de un comando que llega al modelo tiene un tope configurable en Ajustes (15.000 caracteres por defecto, de 2.000 a 100.000). Lo aplica Claude Code (`BASH_MAX_OUTPUT_LENGTH`), que recorta y dice cuánto se omitió. En la ejecución queda la salida que se mostró al modelo.

### F · Caché compartida
- **R109.16** [M21d] El prompt de sistema va de lo más estable a lo que más cambia:
  1. El prompt de Claude Code y las herramientas en orden fijo.
  2. Lo del proyecto: memoria del proyecto y nivel de permisos.
  3. Lo del agente: instrucciones, skills y contextos.
  4. Lo de la ejecución y la carpeta: resumen de la carpeta, git, entregable y división.

  Se comprueba con R109.1: el segundo agente de una misma ejecución que arranca antes de que caduque la caché tiene lecturas de caché en su primer turno.
- **R109.17** [M21d] El mensaje del usuario también va de lo estable a lo que cambia:
  1. La tarea del paso y la petición original.
  2. Su sitio en el flujo y el bucle.
  3. La entrada recibida (la salida del paso anterior), los cambios de C y las respuestas.
  4. La memoria de la ejecución y el intento anterior, al final.

  Cambia R72.18: la memoria sigue en el mensaje del usuario y nunca en el prompt de sistema, pero va al final en vez de antes de la tarea.
- **R109.18** [M21d] Escalonar las ramas en paralelo: si al empezar varias ramas a la vez sus prompts comparten prefijo (mismas herramientas y mismo prompt de sistema hasta lo del agente), la primera arranca sola y las demás esperan a su primera respuesta, con un máximo de 10 segundos. Esperar no gasta hueco de concurrencia de las que esperan ni cuenta para su tiempo máximo.
- **R109.19** [M21d] El modelo no cambia sin motivo:
  - Los reintentos y las continuaciones mantienen el modelo del intento anterior.
  - El motor nunca cambia de modelo por su cuenta sin un evento que lo diga.
  - El editor avisa cuando dos pasos seguidos del mismo agente usan modelos distintos, porque no comparten caché.

### G · No dividir lo que cabe en una sesión
- **R109.20** [M21d] El asistente, al crear un diagrama o al proponer la tarea rápida cuando exista, propone **un solo agente** por defecto. Sus instrucciones lo dicen y lo explican con las mediciones: en tareas que se comprueban con casos (tests, datos), repartir costó entre un 53 % y un 186 % más sin mejorar el resultado. En tareas de diseño o de experiencia de uso, varios especialistas con skills sí lo mejoraron («Huellas»: 8 frente a 6 en lo visual y 8 frente a 7 en usabilidad, a 2,3 veces el coste).
- **R109.21** [M21d] Solo reparte en varios pasos con uno de estos motivos, y dice cuál:
  - Hay partes independientes que se pueden hacer en paralelo.
  - Hacen falta permisos, herramientas o modelos distintos.
  - Hace falta una revisión independiente que el usuario ha pedido.
  - La tarea no cabe en una sesión: muchos archivos o pasos largos.
  - Especialidades distintas con skills, cuando el resultado depende del diseño o de la experiencia de uso. La propuesta dice que cuesta más (unas 2 veces) y por qué compensa.
- **R109.22** [M21d] Al proponer más de un agente, el asistente dice cuántos turnos extra supone repartir frente a hacerlo con uno solo, como estimación. La persona puede pedir «hazlo con un solo agente».

## Fuera de alcance
- Preguntar antes de reintentar cuando la suscripción está cerca de su límite: el SDK no da de forma fiable cuánta cuota queda. Se revisará si lo ofrece.
- Sustituir el prompt de Claude Code por uno propio (decisión 4).
- Cambios en el Supervisor (2 % del gasto) y en el texto que se pasa entre pasos (pequeño).
- Cambiar diagramas o fichas de agentes que ya existen en los proyectos.
- Enseñar el gasto en dinero y qué cuenta el límite de tokens. Eso va en su propia spec, ahora un borrador que hay que renumerar porque el 105 ya está ocupado; ese borrador contradice la decisión 4 de la SPEC-107.
- Reutilizar pasos entre ejecuciones nuevas («ejecutar reutilizando lo que no cambió»): queda para otra spec.
