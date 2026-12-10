# SPEC-106 · «Que decida un agente» en las preguntas del Supervisor

**Estado:** Implementada · **Hito:** M21b · **Paquetes:** `core`, `claude`, `runtime`, `editor`, `ui`, `apps/desktop` · **Rama:** `feature/104-106-ejecuciones`

## Propósito
Cuando el Supervisor cree que un paso no terminó lo pedido, la ejecución pregunta a la persona (R62.4). Para responder bien hay que saber qué pide el diagrama, qué decidieron los pasos anteriores y qué entregó de verdad ese paso. En la ejecución del 10/12/2026 hubo siete preguntas de estas en media hora. En cinco, la respuesta correcta era «Seguir igualmente», y saberlo exigía abrir documentos.

El usuario pidió un botón para que **otro agente Sonnet lea la memoria, lo que pide el diagrama y los agentes, decida y responda**. Es el **Delegado**: la persona pulsa y él contesta a esa pregunta.

## Decisiones (10/12/2026)
1. **Recomendar o responder.**
   - *Primera:* que proponga una respuesta y la persona la confirme.
   - *Revisión:* sigue obligando a leer y a pulsar, que es lo que se quería evitar.
   - *Segunda (elegida):* **responde él**. Pulsar el botón ya es el permiso, y vale solo para esa pregunta. Lo que decidió y por qué queda a la vista.
2. **Con qué información.**
   - *Primera:* lo mismo que recibe el Supervisor.
   - *Revisión:* parte de las falsas alarmas sale de que el Supervisor ve la entrega recortada. Con los mismos datos, se equivocaría igual.
   - *Segunda (elegida):* recibe el contexto y además **puede leer los archivos del proyecto enteros**, en solo lectura, para comprobar el aviso antes de decidir.
3. **Hasta dónde decide.**
   - *Primera:* cualquiera de las tres opciones.
   - *Revisión:* parar la ejecución deja sin hacer los pasos siguientes, y hay decisiones que son solo de la persona, como el contenido sensible o el alcance.
   - *Segunda (elegida):* puede seguir, repetir o repetir con instrucciones. Si cree que hay que parar, o que la decisión no le toca, **devuelve la pregunta** con su opinión.

## Requisitos

### A · El botón
- **R106.1** [M21b] Las preguntas del Supervisor (`kind: 'unfinished'`) tienen «Que decida un agente» junto a las tres opciones, en todos los sitios donde se responden: el panel del paso, el lienzo y la lista de preguntas pendientes.
- **R106.2** [M21b] Al pulsarlo, la pregunta dice «Un agente está decidiendo…», con «Cancelar». La persona puede responder mientras tanto: gana la primera respuesta y la otra se descarta. Pulsarlo dos veces no lanza dos agentes.
- **R106.3** [M21b] Ajustes, en «Supervisor», permite elegir el modelo del Delegado (Sonnet 5.5 por defecto).

### B · Lo que sabe
- **R106.4** [M21b] `Decider.resolve` recibe, como datos y no como órdenes:
  - la pregunta, el aviso del Supervisor y sus pruebas;
  - lo que pidió la persona y la corrección, si la hay;
  - el diagrama, con sus subdiagramas: qué pasos hay antes, después y en paralelo, y qué hace cada agente;
  - la tarea y el propósito del paso, lo que recibió y lo que entregó, entero o con la ruta donde leerlo;
  - la memoria de la ejecución (SPEC-072), la del proyecto (SPEC-076), y las preguntas ya respondidas, diciendo quién respondió.
- **R106.5** [M21b] Tiene `Read`, `Grep` y `Glob` sobre el proyecto, sin escritura, terminal, MCP ni red. Las rutas sensibles siguen prohibidas (SPEC-031). Si el aviso dice que falta algo, tiene que comprobarlo en la entrega o en los archivos antes de decidir. No da por hecho que lo arregle un paso que ya terminó, ni cuenta como prueba lo que la persona respondió en otras preguntas.

### C · Lo que responde
- **R106.6** [M21b] Devuelve la decisión (`continue`, `retry`, `person`), el motivo en una o dos frases, las pruebas (archivo y línea, o paso) y, con `retry`, las instrucciones para el paso: qué corregir, en qué archivo, según qué documento y qué no tocar.
- **R106.7** [M21b] Con `continue` se responde «Seguir igualmente» y con `retry` se envían sus instrucciones, igual que si las escribiera la persona (R62.5). El paso se vuelve a revisar al acabar.
- **R106.8** [M21b] Con `person`, la pregunta sigue abierta y enseña su opinión y por qué no decide. Es obligatorio si cree que hay que parar, si la memoria o un documento dice que esa decisión es de la persona, o si no encuentra pruebas suficientes.
- **R106.9** [M21b] Si acepta una entrega con un error que no bloquea, lo dice. Queda como nota en la memoria de la ejecución, para que lo lean los pasos siguientes.
- **R106.10** [M21b] Como mucho resuelve 2 preguntas del mismo paso en una ejecución. A la tercera, el botón aparece desactivado y dice por qué, para no repetir sin fin.

### D · Que se sepa quién decidió
- **R106.11** [M21b] `agent.answer` lleva `by: 'delegate'` y el motivo. La conversación del paso, la línea de tiempo y el Resumen lo enseñan como «Lo decidió un agente», con sus pruebas.
- **R106.12** [M21b] Una decisión del Delegado no cuenta como dicha por la persona. `verifyRun` la recibe aparte de `decisions` (R62.17), no genera propuestas para la memoria del proyecto (R76.5) y no marca el aviso como falsa alarma (R75.23).
- **R106.13** [M21b] Al reanudar una ejecución, la decisión se reutiliza igual que una respuesta de la persona (R74.6) y conserva quién la tomó.

### E · Límites
- **R106.14** [M21b] Tiene 3 minutos. Si falla, se agota el tiempo o no da una respuesta legible, la pregunta vuelve a la persona con el motivo. Nunca se responde nada por defecto.
- **R106.15** [M21b] No ocupa una plaza de los agentes. Su gasto se ve en tokens dentro del paso y cuenta en el uso de la ejecución, como el del Supervisor.
- **R106.16** [M21b] Con el motor simulado hay un Delegado simulado, que no llama a ningún modelo.
- **R106.17** [M21b] El botón se usa con teclado, y el resultado se anuncia a los lectores de pantalla.

## Escenarios
- **E106.a** *Dado* un Coordinador al que el Supervisor pide archivos, *cuando* se pulsa el botón, *entonces* comprueba en el diagrama que su trabajo es repartir y responde «Seguir igualmente», con el motivo.
- **E106.b** *Dado* un aviso de que falta la parte de música, *cuando* la entrega completa sí la tiene, *entonces* responde «Seguir igualmente» y cita la sección.
- **E106.c** *Dado* un documento que incluye un castigo que Dirección descartó, *cuando* se pulsa el botón, *entonces* repite el paso con instrucciones para quitarlo, citando la decisión de Dirección.
- **E106.d** *Dado* un paso parado por una decisión sobre contenido sensible que los documentos reservan al usuario, *entonces* devuelve la pregunta con su opinión.
- **E106.e** *Dado* el Delegado trabajando, *cuando* la persona responde antes, *entonces* vale la respuesta de la persona y solo hay un `agent.answer`.

## Fuera de alcance
- Decidir solo, sin que nadie pulse. Un «Que decida siempre en esta ejecución» puede venir después, cuando se vea cuánto acierta.
- Las demás preguntas: permisos, revisiones humanas, conflictos, presupuesto y las que hace un agente con `AskUserQuestion`.

## Relación con otras specs
- **SPEC-105 (Observador):** mira la ejecución entera y solo opina. El Delegado resuelve una pregunta concreta porque la persona lo pide, y funciona sin el modo desarrollador. Si hay una opinión del Observador sobre esa pregunta, la recibe como un dato más.
- **Fallos F9 y F10 (10/12/2026):** arreglar el recorte de lo que ve el Supervisor quita falsas alarmas de raíz. Conviene hacerlo antes: esta spec no lo sustituye.

## Riesgos
- **Dar por buena una entrega mala:** tiene que comprobar el aviso y citar pruebas, y sin ellas devuelve la pregunta.
- **Repetir sin fin:** 2 decisiones por paso como máximo.
- **Instrucciones escondidas en una entrega:** todo entra como datos, solo puede leer, y sus instrucciones llegan al paso con los mismos permisos de siempre.
