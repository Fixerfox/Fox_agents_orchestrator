# SPEC-110 · Supervisor preciso: diff incompleto, confirmar antes de alarmar, fuera de alcance con peso y el contexto que le falta

**Estado:** Implementada · **Hito:** M21e · **Paquetes:** `core`, `claude`, `apps/desktop`, `editor`, `ui` · **Rama:** `feature/110-supervisor-preciso`

## Propósito
Que el Supervisor solo pare o avise cuando hay un problema de verdad. Revisadas las alertas de 8 ejecuciones de un mismo diagrama (plantillas de CI/CD, 11-12/12/2026), acierta en lo grave y falla en los detalles:

- **Acertó:** faltaban scripts que los pipelines llamaban (`validate.sh`, `version.sh`, `smoke.sh`, y luego los de calidad). Es el motivo de las 7 ejecuciones juzgadas «no cumple lo pedido», y era cierto. También acertó en los pasos que dejaban el stage `quality` sin scripts.
- **Falsos positivos, casi todos por ver solo un trozo:**
  - «El diff solo tiene 2 líneas, no hay evidencia de que terminara» (gravedad alta, paró y preguntó). El paso había editado con `sed -i` y con `edit_file` de un MCP antes de que hubiera copia previa: el diff solo mostraba el último retoque.
  - «`$ENVIRONMENT` sin definir». Estaba definida como variable del job, fuera del trozo de diff que vio.
  - «El diff está vacío». El cambio estaba en el espacio aislado de la rama; ya corregido en R107.19.
  - «Los cambios podrían estar en una copia aislada y no en el repositorio». Trabajar en la copia es lo normal y luego se junta.
  - «El README dice que se probó y no consta en sus acciones». La prueba la había hecho un paso anterior.
- **Demasiado estricto con «fuera de alcance»:** un `common.sh` auxiliar que los tres scripts pedidos necesitaban y que el paso justificó (la persona lo marcó como falsa alarma), una línea en el README y una comprobación de más en un pipeline.

La causa de fondo: el Supervisor juzga en una sola consulta y sin herramientas, con un diff recortado que no muestra lo que cambiaron comandos o MCP sin copia previa, y de ahí saca conclusiones firmes que no puede comprobar.

Lo que no cambia: las comprobaciones deterministas (R75.4), el verificador opcional (R75.13), los umbrales de Ajustes (R75.10) y el modelo del Supervisor.

## Decisiones (12/12/2026)
1. **Qué hacer con el diff incompleto.**
   - *Primera:* copiar antes de cada comando los archivos que pueda cambiar, para tener siempre el diff entero.
   - *Revisión:* no se sabe qué archivos cambiará un comando; copiar la carpeta entera en cada comando es caro y lento en repositorios grandes.
   - *Segunda (elegida):* marcar en la evidencia los archivos que cambió un comando o un MCP en algún momento del paso («diff incompleto») y prohibir sacar conclusiones de lo que no se ve en ellos. Lo que no se puede ver queda como «sin verificar», no como fallo.
2. **Cómo confirmar.**
   - *Primera:* dar herramientas de lectura al Supervisor en todas las revisiones.
   - *Revisión:* multiplica turnos y coste en cada paso, y la mayoría de revisiones salen bien (en las 8 ejecuciones, 5 de unas 40 alertas fueron graves).
   - *Segunda (elegida):* la revisión sigue siendo una consulta. Solo cuando va a marcar gravedad alta (la que para y pregunta) hay una segunda pasada de confirmación con lectura de archivos, que mantiene solo lo que comprueba.
3. **Fuera de alcance.**
   - *Primera:* quitar la regla.
   - *Revisión:* sirve para ver a un agente que se mete en lo de otro paso o añade algo grande que nadie pidió.
   - *Segunda (elegida):* lo pequeño o justificado va a la nota del paso; solo es aviso lo que toca archivos de otro paso o añade algo con peso.
4. **Modelo.** Se consideró pasar el Supervisor de Haiku a Sonnet. No se hace aquí: los fallos vienen de lo que ve, no de cómo razona. Se revisa con las cifras de R110.12.

## Requisitos

### A · Diff incompleto
- **R110.1** [M21e] Un archivo que cambió durante el paso por un comando (R55) o por una herramienta MCP (R109.14), aunque además tenga copia por Write o Edit, va en la evidencia marcado «diff incompleto», con el motivo (`comando` o `MCP`).
- **R110.2** [M21e] La evidencia dice al Supervisor qué archivos tienen el diff incompleto y que un diff pequeño o vacío en ellos no prueba que falte trabajo. Tampoco prueba nada un trozo de archivo: que una variable o función no aparezca en el diff no significa que no exista.
- **R110.3** [M21e] Lo que el Supervisor no puede comprobar con lo que ve va en una lista aparte, «sin verificar», y no cuenta para la gravedad. Las afirmaciones que solo se apoyan en que algo no aparece en un diff incompleto o recortado van siempre ahí. Lo «sin verificar» va en la nota del paso, no en la pregunta.

### B · Confirmar antes de alarmar
- **R110.4** [M21e] Si la revisión de un paso sale con gravedad alta, antes de avisar o preguntar se hace una pasada de confirmación:
  - con Read, Grep y Glob, sin comandos ni escritura;
  - en la carpeta del paso o en su espacio aislado;
  - con un máximo de 8 turnos;
  - y con la lista de problemas que hay que confirmar.

  Se mantienen solo los problemas que confirma con un archivo y una línea leídos. Los que desmiente leyendo se descartan, y los demás pasan a «sin verificar». La gravedad se recalcula con lo confirmado: si no queda ninguno, el paso no se para ni avisa.
- **R110.5** [M21e] La comprobación final de la ejecución (`verifyRun`) hace lo mismo antes de dar «no cumple»: confirma leyendo cada cosa que dice que falta, por ejemplo que un script que se llama no existe.
  - Si todo queda desmentido, la ejecución cumple.
  - Si se confirma algo, el motivo cita lo confirmado con su archivo y línea.
  - Si no se pudo comprobar nada, el «no cumple» se mantiene, marcado «sin confirmar»: es la última red y no se relaja sin pruebas.
- **R110.6** [M21e] La confirmación es gasto del Supervisor (`source: 'supervisor'`). Si falla o se corta, el veredicto se queda como el de hoy, marcado «sin confirmar».
- **R110.7** [M21e] La alerta y la pregunta enseñan qué se confirmó, con su archivo y línea, y qué quedó sin verificar.

### C · Fuera de alcance con peso
- **R110.8** [M21e] No es «fuera de alcance», y va a la nota del paso:
  - un archivo auxiliar que lo pedido necesita y que el paso justifica;
  - un cambio de pocas líneas en documentación ligado a su trabajo;
  - las pruebas de su propio trabajo.
- **R110.9** [M21e] El aviso `out-of-scope` solo sale en estos casos:
  - Toca archivos que otro paso declaró (R60.16) o creó antes en la ejecución. Gravedad `warning`.
  - Añade algo con peso que nadie pidió: un componente, una dependencia o un paso nuevo del flujo. Gravedad `info`.

  Un motor que no dice los archivos ni el peso sigue avisando como antes.

### D · El contexto que le falta
- **R110.10** [M21e] Si el paso trabajó en un espacio aislado, la revisión lo dice. Es lo normal en las ramas en paralelo: lo suyo se junta después con lo de las demás, y no es un problema.
- **R110.11** [M21e] La revisión recibe un resumen de lo que hicieron los pasos anteriores: sus notas del Supervisor, con tope. Las acciones que ve son solo las de este paso. Lo que el paso cuenta de trabajo hecho antes (por ejemplo, unas pruebas) se contrasta con ese resumen, no con sus propias acciones.

### E · Medir
- **R110.12** [M21e] Cada alerta de revisión dice si se confirmó (`confirmed`) y cuántos puntos quedaron sin verificar. La pestaña Rendimiento enseña, por ejecución:
  - las alertas;
  - cuántas se confirmaron;
  - cuántas marcó la persona como falsas (R75.21).
- **R110.13** [M21e] Los casos de la revisión del 12/12 quedan como pruebas con datos fijos:
  - el archivo cambiado con `sed -i` antes de la copia;
  - la variable definida fuera del trozo de diff;
  - el `common.sh` auxiliar;
  - el trabajo hecho por un paso anterior.

  Cada uno comprueba lo que recibe el Supervisor y cómo se trata su veredicto.

## Fuera de alcance
- Cambiar el modelo del Supervisor (decisión 4).
- Copias previas de los archivos que cambian los comandos (decisión 1).
- Revisar con herramientas todas las revisiones (decisión 2).
- El verificador opcional (R75.13), que ya ejecuta y comprueba cuando se activa.
