# SPEC-109 · Ahorro de tokens en el motor: medir, continuar la sesión, dar los cambios y quitar lo que sobra

**Estado:** Propuesta · **Hito:** M21d · **Paquetes:** `core`, `claude`, `editor`, `ui` · **Rama:** `feature/109-ahorro-de-tokens`

## Propósito
Gastar menos cuota en cada ejecución sin perder calidad, cambiando el motor y no los diagramas.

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

## Decisiones (12/12/2026)
1. **Qué hacer en cada repetición de un paso.**
   - *Primera:* continuar siempre la sesión.
   - *Revisión:* si el paso se cortó por repetir la misma acción o por inactividad, el problema está en ese contexto, y continuarlo lo repetiría. Con un contexto enorme, cada turno cuesta mucho y la calidad baja. Si la carpeta o el modelo cambian, la caché no sirve y el agente trabajaría con rutas viejas.
   - *Segunda (elegida):* continuar cuando el contexto sigue sirviendo y empezar de cero cuando el problema está en él (tabla de R109.6). Empezar de cero nunca es a ciegas: lleva el resumen del intento anterior (R71.8).
2. **Qué cambios se dan al paso siguiente.**
   - *Primera:* el diff entero.
   - *Revisión:* un paso que reescribe 40 archivos llenaría el contexto de todos los que vienen detrás.
   - *Segunda (elegida):* la lista de archivos con qué les pasó y un diff recortado con tope total. El recorte conserva los títulos y las firmas de lo omitido (`clipOutline`, R107.9).
3. **MCP que duplican herramientas propias.**
   - *Primera:* quitarlos siempre.
   - *Revisión:* alguien puede necesitarlos de verdad, por ejemplo para escribir fuera de la carpeta con permisos propios.
   - *Segunda (elegida):* por defecto no se cargan sus herramientas duplicadas y la ficha del agente lo avisa. Se pueden mantener con una opción. Y lo que escriban dentro de la carpeta se registra igual que con Edit y Write.
4. **Prompt propio en vez del de Claude Code.** Queda fuera: ahorraría por turno, pero se perdería calidad en el trabajo de los agentes.
5. **Orden de trabajo.** Primero medir (A). Luego el registro de lo que escriben los MCP (R109.14), porque corrige un fallo. Después continuar la sesión (B), los cambios para el paso siguiente (C), las herramientas (D), las salidas largas (E) y el orden del prompt (F). Cada bloque se comprueba con una ejecución real y las cifras de A.

## Requisitos

### A · Medir
- **R109.1** [M21d] `agent.usage` separa `cacheWriteTokens` (`cache_creation_input_tokens`) de `cachedTokens` (lectura). `inputTokens` sigue siendo el total, para que el límite de tokens no cambie (R83.3).
- **R109.2** [M21d] El resumen de la ejecución y el de cada paso enseñan los tokens nuevos, los escritos en caché y los releídos. Cada paso enseña además sus turnos y el contexto medio por turno, a partir del `context_tokens` del SDK.
- **R109.3** [M21d] El resumen cuenta cuántos intentos continuaron su sesión y cuántos empezaron de cero, con el motivo de cada uno.

### B · Continuar la sesión
- **R109.4** [M21d] Cada intento de un paso de agente guarda el id de su sesión, la carpeta y el modelo. Van en un evento nuevo, `agent.session`, que no lleva el contenido de la sesión.
- **R109.5** [M21d] Estas repeticiones continúan la sesión del intento anterior (`resume`), enviando solo lo nuevo:

  | Por qué se repite | Lo que se envía |
  |---|---|
  | Error temporal (red, sobrecarga) | «Continúa donde lo dejaste» |
  | No usó lo obligatorio | Lo que le faltó usar |
  | El Supervisor pide «Repetir el paso» | El hallazgo del Supervisor |
  | «Confirmar» con cambios | Lo que pide el usuario |
  | Vuelta de un bucle, en el mismo paso | Lo que llega en esa vuelta (el informe de QA) |
  | La memoria de la ejecución cambió desde el último turno | Lo añadido, además de lo anterior |

- **R109.6** [M21d] Estas repeticiones empiezan una sesión nueva, con el resumen del intento anterior:
  - Se cortó por repetir la misma acción o por inactividad.
  - El contexto de la sesión pasa del 60 % de la ventana del modelo.
  - Cambió la carpeta de trabajo (otro espacio aislado) o el modelo.
  - Ya lleva 3 continuaciones seguidas.
  - Es una corrección pedida en otra ejecución (R53).
  - La sesión ya no existe o no se puede abrir. En ese caso, no cuenta como intento fallido.
- **R109.7** [M21d] Al reanudar tras un cierre de la app (R74.5), el paso cortado continúa su sesión si sigue existiendo y la carpeta es la misma. Si no, empieza de cero como hoy.
- **R109.8** [M21d] Ante un error de límite de uso, se espera lo que pide el servicio en vez de gastar los intentos. Si la suscripción está cerca del límite, se pregunta a la persona antes de reintentar.
- **R109.9** [M21d] La transcripción del paso dice si el intento continúa la sesión del intento N o empieza de cero, y por qué (`agent.request` con `continued` y `freshReason`).

### C · Lo que cambió, para el paso siguiente
- **R109.10** [M21d] La entrada de un paso añade «Cambios de los pasos anteriores», con los archivos que tocaron los pasos de los que recibe:
  - De cada archivo: ruta, si se creó, se modificó o se borró, y el tamaño.
  - Un diff recortado con `clipOutline`, con un tope total de 8.000 caracteres.
  - Los archivos de «autor sin confirmar» (R107.6) van aparte.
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
- **R109.15** [M21d] La salida de un comando que llega al modelo tiene un tope configurable (15.000 caracteres por defecto) y se recorta por el medio, diciendo cuánto se omitió. En la ejecución queda la salida que se mostró al modelo.

### F · Caché compartida
- **R109.16** [M21d] El prompt de sistema va de lo más estable a lo que más cambia:
  1. El prompt de Claude Code y las herramientas en orden fijo.
  2. Lo del proyecto: memoria del proyecto y nivel de permisos.
  3. Lo del agente: instrucciones, skills y contextos.
  4. Lo de la ejecución y la carpeta: resumen de la carpeta, git, entregable y división.

  Se comprueba con R109.1: el segundo agente de una misma ejecución que arranca antes de que caduque la caché tiene lecturas de caché en su primer turno.

## Fuera de alcance
- Sustituir el prompt de Claude Code por uno propio (decisión 4).
- Cambios en el Supervisor (2 % del gasto) y en el texto que se pasa entre pasos (pequeño).
- Cambiar diagramas o fichas de agentes de los proyectos.
