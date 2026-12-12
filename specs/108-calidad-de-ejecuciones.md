# SPEC-108 · Calidad de las ejecuciones: corrección que llega a todos, skills en ramas, reanudar sin repetir y ramas rescatadas

**Estado:** Implementada · **Hito:** M21c · **Paquetes:** `core`, `claude`, `workspace`, `store`, `runtime`, `ui` · **Rama:** `fix/108-calidad-ejecuciones`

## Propósito
Corregir cuatro fallos de la app que salieron al revisar seis ejecuciones de un mismo diagrama (plantillas de CI/CD):

1. **La corrección no pasaba de un paso.** Al «Pedir corrección» en un paso, solo ese paso la recibía (R53.8). Los pasos que dependen de él se repetían sin saber qué había pedido el usuario. Por eso volvían a meter lo que se había pedido quitar.
2. **Las ramas en paralelo no podían leer sus skills.** Un agente de una rama aislada que hacía `ls` o `cat` sobre `<proyecto>/.orquestador/skills/…` recibía «carpeta original de una rama en paralelo». El comando se miraba entero y con `;`, `|` o `2>/dev/null` nunca se daba por «solo lectura».
3. **«Reanudar» repetía en vano.** Una ejecución que llegó a la salida y falló en la comprobación final se reanudaba reutilizando todos los pasos. Volvía a fallar igual a los pocos segundos.
4. **Una ejecución cortada perdía el trabajo de sus ramas.** Al arrancar, la app borraba los espacios de las ramas que quedaron abiertos (R73.18) sin guardar nada. Al reanudar se rehacían esos pasos desde cero.

## Decisiones (12/12/2026)
1. **A quién llega la corrección.**
   - *Primera:* a todos los pasos que se repiten.
   - *Revisión:* la salida y los routers no son agentes; añadir texto a la salida cambiaría el resultado final.
   - *Segunda (elegida):* a los pasos de agente y de subdiagrama del nivel principal que dependen del corregido por aristas hacia delante. Lo reciben una vez, la primera vez que arrancan, con el nombre del paso corregido y lo pedido, sin la entrega anterior. No se emite otro `correction.applied`, para que la memoria no cuente dos veces la misma corrección.
2. **Qué puede leer una rama de la carpeta original.**
   - *Primera:* abrir solo `.orquestador/skills` y `.orquestador/contexts`.
   - *Revisión:* el agente también lista la carpeta original para orientarse (`ls D:/…/Prueba`), y leer no rompe el aislamiento. Lo que lo rompe es escribir o entrar en ella.
   - *Segunda (elegida):* el comando se parte en órdenes (`;`, `&&`, `||`, saltos de línea) y cada orden en los tramos de su tubería. Cada orden que nombra la carpeta original tiene que ser de solo lectura en toda su tubería, así `find … | xargs rm` sigue sin poder borrar. Ninguna puede entrar con `cd` o `pushd`. Con variables o sustituciones (`$`, `` ` ``, `%`) no se sabe a qué apuntan y se rechaza como antes.
3. **Reanudar lo que llegó a la salida.**
   - *Primera:* dejar reanudar y avisar después.
   - *Revisión:* gasta cuota y tiempo para dar el mismo veredicto.
   - *Segunda (elegida):* no se reanuda. El error dice por qué y propone «Pedir corrección».
4. **Qué hacer con los espacios de una ejecución cortada.**
   - *Primera:* no borrarlos nunca.
   - *Revisión:* se acumularían copias enteras de proyectos grandes (Unity) en los datos de la app.
   - *Segunda (elegida):* al arrancar se guarda en la ejecución solo lo que la rama cambió (archivos cambiados o nuevos y la lista de borrados), y después se borra el espacio. Al reanudar, esa rama se reabre con lo rescatado encima y sus pasos terminados se reutilizan.

## Requisitos

### A · La corrección llega a lo que depende del paso
- **R108.1** [M21c] Al corregir un paso, los pasos de agente y de subdiagrama del nivel principal que dependen de él por aristas hacia delante (`correctionDownstream(diagram, nodeId)`) reciben un aviso de la corrección. Los que no dependen de él, la salida y los routers no lo reciben.
- **R108.2** [M21c] El aviso (`composeCorrectionNote`) va detrás de la entrada del paso, bajo «Corrección pedida por el usuario en un paso anterior». Dice qué paso se corrigió y lo que pidió el usuario. No incluye la entrega anterior y no cambia los archivos de la entrada.
- **R108.3** [M21c] Cada paso recibe el aviso una sola vez: la primera vez que arranca, y solo después de que el paso corregido haya recibido la corrección. No se emite otro `correction.applied`.

### B · Skills y carpeta original en las ramas en paralelo
- **R108.4** [M21c] En una rama en paralelo, un comando que nombra la carpeta original se permite si solo la lee (`onlyReadsOriginal`):
  - Se parte en órdenes (`;`, `&&`, `||`, saltos de línea) y cada orden en los tramos de su tubería. Antes se quitan las redirecciones a `/dev/null` y `2>&1`.
  - Toda orden que nombra la carpeta tiene que ser de solo lectura en todos sus tramos (R47).
  - Ninguna orden que la nombra puede usar `cd` o `pushd`.
  - Un comando con `$`, `` ` `` o `%` no se permite.
  - Escribir en la carpeta original sigue prohibido (R73.8). La carpeta original se lee sin preguntar, como la del proyecto (R87.5).

### C · Reanudar sin repetir
- **R108.5** [M21c] `nothingToResume(diagram, events)` es cierto si un nodo de salida del nivel principal terminó bien. Una ejecución así no se reanuda, ni desde la vista ni desde el asistente. El error (`NOTHING_TO_RESUME`) dice que reanudar repetiría el mismo resultado y propone «Pedir corrección».

### D · Ramas rescatadas
- **R108.6** [M21c] Al abrir el espacio de una rama se guarda, junto a él y fuera de él (`<espacio>.json`), de qué ejecución es, el nombre de la rama, lo que se ignora y la foto base. Al cerrar el espacio se borra.
- **R108.7** [M21c] Al arrancar la app, antes de borrar un espacio que quedó abierto, se rescata lo que la rama cambió respecto a su foto base. Los archivos cambiados o nuevos van a `.orquestador/runs/<runId>/rescued/<espacio>/` y la lista a `rescued/<espacio>.json`, con los cambiados y los borrados. Sin registro o sin cambios no se guarda nada. `RunRepository.readRescued` devuelve lo rescatado por id de espacio.
- **R108.8** [M21c] `workspace.opened` lleva `spaceId`, el id del espacio, y `rescued: true` cuando el espacio se abrió con lo rescatado.
- **R108.9** [M21c] Al reanudar, `replayPlan(events, rescued)` toma como no perdida una rama sin juntar cuyo espacio se rescató:
  - Sus pasos terminados se reutilizan.
  - Su espacio nuevo se abre con lo rescatado encima. Los archivos rescatados y los borrados cuentan como cambios de la rama y se fusionan al juntarla.
  - Si la rama no se rescató, sigue valiendo R74.14.

### E · Rutas de Git Bash
- **R108.10** [M21c] En Windows, la carpeta original también se reconoce escrita como la escribe Git Bash (`/c/Users/…` para `C:\Users\…`), sin distinguir mayúsculas. Así, escribir en ella o entrar con `cd` sigue prohibido en una rama en paralelo (R73.8, R108.4). Salió al probar SPEC-108 con agentes reales.
