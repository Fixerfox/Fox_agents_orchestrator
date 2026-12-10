# SPEC-107 · Ejecuciones grandes: aislamiento, autoría, revisión y tokens

**Estado:** Implementada · **Hito:** M20b · **Paquetes:** `core`, `claude`, `workspace`, `editor`, `ui`, `apps/desktop` · **Rama:** `fix/ejecuciones-grandes`

## Propósito
Corregir los fallos de la app que salieron al vigilar la primera ejecución grande: 11 departamentos, unos 80 pasos y un proyecto de Unity sin Git. Las ramas no se aislaban, los pasos acabados tardaban minutos en cerrarse, el Supervisor avisaba de faltas que no existían y el total de tokens no decía lo que parecía.

Los nombres de los pasos de un subdiagrama (F2) se resuelven en SPEC-104.

## Decisiones (10/12/2026)
1. **Qué carpetas no se copian ni se vigilan.**
   - *Primera:* una lista fija de nombres (`Library`, `Temp`…).
   - *Revisión:* en un proyecto que no sea de Unity, `Library` puede ser código de la persona.
   - *Segunda (elegida):* se reconoce el proyecto por lo que tiene al lado (en Unity, `Assets` y `ProjectSettings`) y solo entonces se saltan sus carpetas generadas. `Build` y `Builds` no están en la lista: si un paso compila el juego en una rama, el resultado tiene que volver.
2. **De quién es un archivo cuando dos pasos comparten carpeta.**
   - *Primera:* quitarlo de los dos.
   - *Revisión:* se perdería el registro de archivos que sí existen.
   - *Segunda (elegida):* si otro paso lo escribió con sus herramientas, es de ese otro. Si coincidieron dos comandos, se registra como «autor sin confirmar» y no sirve de prueba contra el paso.
3. **Recortes en la revisión.**
   - *Primera:* enviar siempre todo.
   - *Revisión:* un paso con 250 archivos llenaría el contexto y gastaría la cuota.
   - *Segunda (elegida):* topes más altos y, al recortar, conservar los títulos y las firmas de lo omitido. El Supervisor sabe que un recorte no es una falta.
4. **Qué número de tokens se enseña.**
   - *Primera:* dejar de contar la caché, como antes de SPEC-083.
   - *Revisión:* el límite de tokens volvería a no frenar nada.
   - *Segunda (elegida):* el límite sigue contando todo (R83.3), pero el número que se enseña primero es lo nuevo (entrada sin releer más salida), con lo releído de la caché al lado. En el caso real, «7,1 M nuevos · 53,7 M releídos» en vez de «60,8 M».

## Requisitos

### A · Aislamiento y archivos
- **R107.1** [M20b] `generatedFolders(names)`, función pura de `core`, devuelve las carpetas generadas de una carpeta a partir de los nombres que contiene: Unity (`Assets` y `ProjectSettings`), Unreal (un `.uproject`) y Godot (`project.godot`). Sin esas señales devuelve la lista vacía.
- **R107.2** [M20b] Al aislar una rama y al fusionarla no se copian ni se comparan las carpetas de R107.1, a cualquier profundidad.
- **R107.3** [M20b] Un archivo de la carpeta de trabajo que no se puede leer (bloqueado por otro programa) se salta con un aviso que dice cuál, y la rama se aísla igual. Si el que no se puede leer está en la rama, la fusión falla: nunca se toma por borrado.
- **R107.4** [M20b] La foto de la carpeta con la que se ve qué cambia un comando (R55.2) tampoco entra en las carpetas de R107.1, haya Git o no.

### B · Autoría
- **R107.5** [M20b] Un archivo que otro paso escribió con sus herramientas mientras se ejecutaba un comando no se apunta al paso del comando.
- **R107.6** [M20b] Si mientras se ejecutaba un comando otro paso ejecutaba otro en la misma carpeta, lo que cambió se registra con `uncertain: true`. La lista de archivos lo enseña como «autor sin confirmar», y en la revisión sale aparte, sin contar como creado ni modificado por el paso.

### C · Huecos
- **R107.7** [M20b] Un paso revisado que ya no tiene que trabajar se cierra sin volver a pedir un hueco de concurrencia. Solo lo pide si va a hacer otro intento.
- **R107.8** [M20b] Un paso que vuelve a pedir su hueco (tras una respuesta o para corregir) pasa delante de los que todavía no han empezado.

### D · Supervisor
- **R107.9** [M20b] `clipOutline(text, max)`, función pura de `core`, recorta por el medio como `clipMiddle` y añade los títulos de la parte omitida, sin pasar de `max`. La usan la revisión (24.000 caracteres para lo entregado y 12.000 para lo recibido), los routers y el evaluador de los bucles.
- **R107.10** [M20b] El diff de la revisión (R75.7) tiene 24.000 caracteres. Los archivos que no caben enteros se reparten lo que queda: de cada uno va el principio, el final y sus títulos o firmas. Solo si la parte sale a menos de 400 caracteres, queda en una línea con su nombre. Los archivos creados por un comando también enseñan su contenido.
- **R107.11** [M20b] Las instrucciones del Supervisor dicen que lo marcado como omitido, o que no cabe, existe y no es una falta.
- **R107.12** [M20b] Si el paso es un Coordinador, la revisión sabe que lo suyo es repartir el trabajo en texto, y que no crear archivos no es una falta.
- **R107.13** [M20b] Si falla la revisión de un paso, se reintenta una vez, salvo que se haya agotado el tiempo. Si vuelve a fallar, el aviso `unchecked` dice el motivo.
- **R107.19** [M20b] En una rama aislada, la revisión lee el diff en el espacio de esa rama, no en la carpeta de trabajo, donde todavía no están sus cambios.

### E · Comandos largos en Windows
- **R107.14** [M20b] En Windows, un comando de Bash de más de 7.500 caracteres se rechaza antes de ejecutarse, con un mensaje que dice que el archivo se escriba con `Write`. Las instrucciones del agente también lo dicen.

### F · Tokens
- **R107.15** [M20b] `usageText` enseña primero los tokens nuevos (`inputTokens − cachedTokens + outputTokens`) y después los releídos de la caché: «7,1 M tokens · 53,7 M releídos de caché». Sustituye el orden de R83.6.
- **R107.16** [M20b] Todos los sitios con tokens de una ejecución usan esa cuenta: barra superior, resumen en vivo, aviso de fin, Resultado, historial, métricas, ficha del paso y conversación. La pista de la barra explica las dos cifras y que el límite de tokens cuenta ambas.
- **R107.17** [M20b] Las consultas de la app (Supervisor, routers, evaluador, Juez) dicen también cuánto leyeron de la caché, y `meta.json` guarda `cachedTokens`. Una ejecución anterior, sin ese dato, se enseña como hasta ahora.

### G · Veredictos que nadie lee
- **R107.18** [M20b] Al validar un diagrama, si la tarea de un paso pide un veredicto escrito («VEREDICTO: …», «RUTA: …») y no va a un router ni a una revisión, sale un aviso. No impide ejecutar. Dentro de un bucle no se avisa: lo puede leer el evaluador.
- **R107.20** [M20b] La revisión en modo veredicto (R34.6) entiende también «APRUEBA» y «RECHAZA», que es como lo escriben muchos agentes.

## Escenarios
- **E107.a** *Dado* un proyecto de Unity abierto y sin Git, *cuando* se aíslan dos ramas, *entonces* se copian `Assets` y `ProjectSettings`, no `Library` ni `Temp`.
- **E107.b** *Dado* 1 hueco, un paso en revisión y otro largo en la cola, *cuando* la revisión lo da por bueno, *entonces* se cierra sin esperar al largo.
- **E107.c** *Dada* una entrega de 30.000 caracteres con una sección en medio, *entonces* el Supervisor recibe el título de esa sección.
- **E107.d** *Dados* dos pasos en la misma carpeta, *cuando* uno busca con un script mientras el otro edita `a.md`, *entonces* `a.md` solo sale en el segundo.

## Riesgos
- **Un comando que cambia un archivo que otro paso acaba de escribir** queda a nombre del otro. Es raro y, con las ramas aisladas, no pasa.
- **Más texto por revisión:** hasta unos 10.000 tokens más en los pasos grandes. Compensa frente a una falsa alarma que para la ejecución.
