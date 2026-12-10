# SPEC-104 · Ver por dentro un subdiagrama mientras se ejecuta

**Estado:** Implementada · **Hito:** M20a · **Paquetes:** `core`, `store`, `runtime`, `editor`, `ui`, `apps/desktop` · **Rama:** `feature/104-106-ejecuciones`

## Propósito
En una ejecución, un subdiagrama es una caja cerrada: dice «en marcha», pero no qué paso de dentro trabaja, cuántos quedan ni cuál falló. Con un diagrama hecho de departamentos (11 subdiagramas y unos 80 pasos en el caso que motivó esta spec) la persona no sabe qué está pasando.

Lo que ya hay y lo que falta (10/12/2026):
- Los eventos de dentro llevan `nodePath` y `deriveLive` ya guarda su estado con la ruta completa (`subdiagram-11/agent-2`). El motor no tiene que emitir nada nuevo.
- `nodeLabel` solo entra en bucles: los pasos de dentro de un subdiagrama salen con su id (`agent-2`), no con su nombre.
- La copia de los subdiagramas que usa la ejecución (R52.1) solo está en memoria. En disco queda `diagram.json`, que es el diagrama principal.

## Decisiones (10/12/2026)
1. **Cómo se enseña lo de dentro.**
   - *Primera:* desplegar el subdiagrama dentro del lienzo principal.
   - *Revisión:* con 8 departamentos a la vez no cabe, mueve los demás nodos y con subdiagramas dentro de subdiagramas no se lee.
   - *Segunda (elegida):* dos niveles. En el nodo, un **resumen** del avance y de los pasos activos, sin abrir nada. Y **entrar** en él, con migas de pan para volver, como al editar un bucle.
2. **De dónde sale el diagrama de dentro.**
   - *Primera:* leer el diagrama guardado en el proyecto.
   - *Revisión:* si se edita o se borra durante o después de la ejecución, se enseñaría algo distinto de lo que se ejecutó.
   - *Segunda (elegida):* la ejecución guarda en su carpeta la copia que usó. En una ejecución antigua, sin copia, se dibujan los pasos como lista a partir de los eventos y se dice por qué.
3. **Seguir la acción.**
   - *Primera:* entrar solo en el subdiagrama que trabaja.
   - *Revisión:* con varios a la vez, la vista saltaría de uno a otro y se llevaría a la persona de donde está mirando.
   - *Segunda (elegida):* nunca se entra solo. Una lista «Ahora mismo» dice todo lo que está trabajando, a cualquier nivel, y lleva allí al pulsar.

## Requisitos

### A · Datos
- **R104.1** [M20a] Al lanzar, `store` guarda en la carpeta de la ejecución la copia de cada subdiagrama usado, a cualquier profundidad y con su versión resuelta. Es la misma copia que se ejecuta (R52.1, R74.9). Si no se puede guardar, la ejecución sigue.
- **R104.2** [M20a] `runDiagrams(runId)` devuelve esas copias por un canal IPC validado, sin rutas. Una ejecución anterior a esta spec devuelve la lista vacía, no un error.
- **R104.3** [M20a] `nodeLabel` resuelve nombres dentro de subdiagramas y de bucles, en cualquier combinación. Los usan el panel del paso, la línea de tiempo, los avisos, las preguntas, el registro y la Galería. Sin la copia, se usa el nombre del agente y, si no, el id.
- **R104.4** [M20a] `subdiagramProgress(diagram, live, path)`, función pura de `editor`, devuelve los pasos totales y terminados, los activos con su estado, los fallidos, los que esperan respuesta y el coste y los tokens de dentro. No cuenta Entrada ni Salida. Un bucle de dentro cuenta como un paso y dice su vuelta.

### B · Resumen en el nodo
- **R104.5** [M20a] En una ejecución, el nodo del subdiagrama enseña «3 de 6» con una barra y los pasos activos por su nombre: dos como mucho y «+N». La barra solo sale mientras trabaja. Si las tarjetas no caben, las filas se separan lo justo en esta vista; el diagrama no cambia.
- **R104.6** [M20a] Lo que necesita a la persona sube al nodo, y a todos los que lo contienen: una pregunta pendiente, un fallo o un aviso del Supervisor. Pulsar esa marca lleva al paso.

### C · Entrar
- **R104.7** [M20a] Doble clic, Intro o «Ver por dentro» abre el diagrama de dentro en el mismo lienzo, en solo lectura y con su estado en vivo: pasos activos, ruta tomada, archivos y avisos. Pulsar un paso abre su panel, como en el nivel principal.
- **R104.8** [M20a] Unas migas de pan dicen dónde se está («Desarrollo › Dept. Arte (Unity)»), con el estado de cada nivel, y llevan a cualquiera. Escape sube un nivel. Funciona con subdiagramas dentro de subdiagramas y de bucles.
- **R104.9** [M20a] La vista nunca cambia de nivel por sí sola. Si algo pide atención en otro nivel, se avisa con un botón para ir.
- **R104.10** [M20a] Al entrar, la ejecución no cambia: pausar, cancelar y responder siguen en el mismo sitio y actúan sobre toda ella.

### D · «Ahora mismo»
- **R104.11** [M20a] La ejecución tiene una lista plegable con todos los pasos activos de cualquier nivel: ruta con nombres, estado, última herramienta y tiempo. Pulsar uno entra en su nivel y lo selecciona.
- **R104.12** [M20a] La línea de tiempo agrupa los pasos por subdiagrama. Cada grupo se pliega y, plegado, enseña su avance, su duración y su coste.

### E · Terminadas y accesibilidad
- **R104.13** [M20a] Todo lo anterior funciona igual en una ejecución terminada, interrumpida o reanudada, aunque los diagramas hayan cambiado o ya no existan. Sin la copia, se enseñan los pasos que empezaron, sin conexiones, y por qué. Un subdiagrama reutilizado al reanudar lo dice.
- **R104.14** [M20a] Se puede usar solo con teclado. El nodo dice su avance en su `aria-label`, los cambios de nivel se anuncian, y la barra y las marcas no dependen solo del color.
- **R104.15** [M20a] Con 100 pasos en 12 subdiagramas y 5000 eventos, recalcular el avance tarda menos de 16 ms, y solo se vuelven a dibujar los nodos que cambian.

## Escenarios
- **E104.a** *Dado* un diagrama con 8 departamentos en paralelo, *cuando* trabajan 4, *entonces* cada nodo enseña su avance y sus pasos activos, y «Ahora mismo» los lista todos.
- **E104.b** *Dado* el paso «Sistemas y economía» dentro de «Dept. Game Design», *cuando* se entra en el departamento, *entonces* se ve trabajando y, al pulsarlo, se abre su conversación.
- **E104.c** *Dado* un paso de dentro que pregunta algo, *cuando* la persona está en el nivel principal, *entonces* el nodo del departamento lleva la marca de pregunta y pulsarla lleva al paso.
- **E104.d** *Dado* un departamento editado después de ejecutarlo, *cuando* se abre esa ejecución, *entonces* por dentro se ve como era al ejecutarse.
- **E104.e** *Dada* una ejecución anterior a esta spec, *cuando* se entra en un subdiagrama, *entonces* se ve la lista de sus pasos y por qué no hay diagrama.

## Fuera de alcance
- Editar el subdiagrama, o pausar o cancelar solo uno, desde la ejecución.
- La vista «Fábrica» (SPEC-101), donde un subdiagrama sigue siendo una estación. Entrar en ella puede reutilizar R104.2 y R104.4 más adelante.

## Riesgos
- **Nombres repetidos:** casi todos los departamentos tienen un `agent-1`. Todo se busca por la ruta completa, nunca solo por el id; un test usa dos subdiagramas con los mismos ids.
- **Mismo diagrama usado dos veces:** comparten copia, pero no estado. El estado va por la ruta del nodo.
- **Demasiada información en el nodo:** dos pasos activos como máximo; lo demás, al entrar o en «Ahora mismo».
