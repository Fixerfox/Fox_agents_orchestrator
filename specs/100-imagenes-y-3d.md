# SPEC-100 · Imágenes y 3D en la ejecución, y resumen visual en la Salida

**Estado:** Parcial: M19a implementada, M19b pendiente · **Hito:** M19a, M19b · **Paquetes:** `core`, `claude`, `runtime`, `store`, `editor`, `ui`, `apps/desktop` · **Rama:** `spec/100-imagenes-y-3d`

## Propósito
El 07/12/2026, ejecutando un diagrama de preproducción de un RPG, el usuario preguntó si el visor de la ejecución enseña lo que generan los agentes cuando trabajan con un MCP de Blender o de imágenes. Hoy no del todo:

| Contenido | Hoy |
|---|---|
| Imágenes guardadas en la carpeta (png, jpg, webp, svg…) | Se ven (R54.4) |
| Modelos 3D (`.glb`, `.gltf`, `.obj`, `.stl`) | Salen como «otro archivo», sin vista previa |
| Imágenes que devuelve una herramienta MCP (la captura `look` de Blender, `generate_image`…) | Se pierden: `ClaudeMapper` solo guarda el texto del resultado |
| Lo que un MCP guarda fuera de la carpeta de trabajo | No se ve: el visor solo mira la carpeta |

Además, el usuario pidió que **la Salida pueda montar un resumen visual en HTML** de todo lo generado, para verlo en el Orquestador.

## Decisiones (07/12/2026)
1. **Visor 3D.**
   - *Primera:* el componente `<model-viewer>`.
   - *Revisión:* trae su propia copia de three.js, es un web component (encaja peor con React) y no abre `.obj` ni `.stl`.
   - *Segunda:* **three.js** con sus cargadores de glTF, OBJ y STL, cargado con `import()` dentro de la interfaz.
   - *Revisión de la segunda (07/12, al implementar):* la interfaz se empaqueta en un solo archivo (IIFE), así que `import()` no lo separa y three.js pesaría igual en el arranque. Además, para cargar los modelos habría que abrir la CSP de la ventana (`connect-src`) al protocolo de vistas previas.
   - *Tercera (elegida):* **three.js en una página propia, `orq-preview://viewer/model.html`**, empaquetada aparte y abierta en un `iframe` aislado, como las webs (R54.4). La interfaz no carga three.js ni cambia su CSP. La página solo puede leer del protocolo de vistas previas. Formatos: `.glb`, `.gltf` (con sus `.bin` y texturas), `.obj` y `.stl`. Fuera: `.fbx` (cargador pesado y formato cerrado) y `.blend`, que ningún visor web abre. A los agentes se les pide exportar a `.glb` (decisión 4).
2. **Imágenes de las herramientas.**
   - *Primera:* meterlas en el evento como `data:` en `events.jsonl`.
   - *Revisión:* una captura pesa cientos de KB. El registro se lee entero al abrir una ejecución y se manda por lotes a la interfaz, así que crecería sin límite.
   - *Segunda (elegida):* se guardan como archivos en la carpeta de la ejecución (`media/`) a través del puerto `RunRepository`, y el evento solo lleva una referencia. Tienen límites de tamaño y de número.
3. **Dónde se ven.**
   - *Primera:* solo en la transcripción del agente.
   - *Revisión:* para revisar el trabajo de un artista hay que ir paso a paso, mensaje a mensaje.
   - *Segunda (elegida):* en la transcripción (miniatura junto a la herramienta) **y** en una pestaña **«Galería»** del paso y de la ejecución, con todas las imágenes y modelos juntos.
4. **Pista a los agentes.**
   - *Primera:* una línea en el prompt de sistema de todos los agentes.
   - *Revisión:* gasta tokens en cada turno de agentes que no generan nada visual.
   - *Segunda (elegida):* la línea solo va a los agentes que tienen algún servidor MCP: «Guarda lo que generes (imágenes, modelos) dentro de la carpeta de trabajo; si trabajas en Blender, exporta los modelos a .glb».
5. **Resumen visual en la Salida.**
   - *Primera:* que el compositor del entregable (`Decider.transform`, R46.6) escriba el HTML a partir del listado de archivos.
   - *Revisión:* `transform` no ve los archivos, solo sus nombres. Para un resumen visual tiene que poder mirarlos (dimensiones, contenido de un Markdown, qué hay en cada imagen), y eso es trabajo de agente.
   - *Segunda (elegida):* un elemento nuevo del entregable, **`visual`**, que hace **un agente** con herramientas de **solo lectura** sobre las copias de la ejecución. Escribe un `resumen.html` autocontenido que enlaza esas copias, y se ve en «Resumen» y en el visor.
6. **Seguridad del HTML.** El resumen lo escribe un modelo y puede contener cualquier cosa. Se abre como cualquier web del visor: por el protocolo `orq-preview`, de solo lectura, con su CSP (sin red, sin salir de la carpeta de la ejecución) y en un `iframe` aislado. No ve `window.orquestador`.

## Requisitos

### A · Visor 3D (M19a)
- **R100.1** [M19a] `previewFile` devuelve `kind: 'model'` para `.glb`, `.gltf`, `.obj` y `.stl`, con `format` y una `url` del protocolo `orq-preview` (la copia del paso o, en marcha, la carpeta, como una web). Nunca usa `dataUrl`. Por encima de 100 MB devuelve `kind: 'other'` con `tooLarge: true`.
- **R100.2** [M19a] La copia de un paso (R54.3) incluye, junto a un `.gltf`, los recursos relativos que nombra (`buffers[].uri` y `images[].uri`, sin `data:` ni rutas que salgan de la carpeta) y, junto a un `.obj`, su `.mtl` y las texturas que este nombra. El protocolo los sirve con la misma regla que los recursos de una web.
- **R100.3** [M19a] El visor es la página `orq-preview://viewer/model.html#src=<url>&format=<f>`:
  - El proceso principal la sirve desde los archivos de la app, con su propia CSP: scripts solo suyos y `connect-src`/`img-src` solo de `orq-preview:` (y `blob:`/`data:` para las texturas). Las respuestas de modelos llevan `Access-Control-Allow-Origin: *`, para que el marco aislado (origen `null`) pueda leerlas.
  - Solo acepta un `src` del protocolo de vistas previas y un `format` conocido; si no, dice que no puede enseñarlo.
  - La interfaz la abre en un `iframe` con `sandbox="allow-scripts"`. Dentro enseña el modelo:
  - centrado y encuadrado, con luz neutra y una rejilla, que se puede apagar;
  - se gira, se acerca y se mueve con el ratón, y «Reencuadrar» lo devuelve a la vista inicial;
  - pie con triángulos, materiales y tamaño;
  - si no se puede cargar, dice por qué sin romper la pantalla.
- **R100.4** [M19a] En el lienzo de la ejecución, la ficha de un modelo lleva el icono de 3D. Su vista previa pequeña es el visor con `&thumb=1`: dibuja una sola imagen, sin controles, y libera el contexto WebGL, para que diez modelos no pongan diez escenas a la vez. La grande es el visor de R100.3.

### B · Imágenes de las herramientas (M19a)
- **R100.5** [M19a] `ClaudeMapper` conserva los bloques `image` del resultado de una herramienta (`source.type: 'base64'`, `media_type` de imagen) y emite `tool_media { tool, id, mime, bytes }` además del `tool_result` con el texto.
- **R100.6** [M19a] El orquestador guarda cada imagen con el puerto `MediaStore.save(runId, bytes, mime)` de `core`, que implementa `store` escribiéndola en `.orquestador/runs/<runId>/media/<n>.<ext>`, y emite `tool.media { nodeId, tool, mediaId, mime, size }`. Los límites los lleva `core` (`MediaQuota`), no el adaptador. Sin `MediaStore` (pruebas, motor simulado) el evento lleva `skipped: 'unavailable'`. Límites: 10 MB por imagen y 300 imágenes o 200 MB por ejecución. Por encima, el evento lleva `skipped: 'limit'` y no se guarda nada. Solo se aceptan `image/png`, `image/jpeg`, `image/webp` y `image/gif`.
- **R100.7** [M19a] `previewMedia(runId, mediaId)` devuelve la imagen como en R54.4. Un `mediaId` que no sea de esa ejecución da `not-found`, sin rutas en el mensaje.
- **R100.8** [M19a] La transcripción del agente enseña la miniatura bajo la herramienta que la devolvió, y al pulsarla se abre en grande. Si se saltó por límite, enseña «Imagen no guardada: límite de la ejecución».

### C · Galería (M19a)
- **R100.9** [M19a] La ficha de un paso y la de la ejecución tienen la pestaña **«Galería»** si hay algo que enseñar. Reúne, en orden de llegada, las imágenes y modelos de las copias de archivos (R54.3) y las de las herramientas (R100.6). Cada elemento lleva el paso y su origen («archivo» o la herramienta), y se abre en el visor.

### D · Pista a los agentes (M19a)
- **R100.10** [M19a] El prompt de sistema de un agente con al menos un servidor MCP lleva la línea de la decisión 4, una sola vez. Uno sin MCP no la lleva.

### E · Resumen visual en la Salida (M19b)
- **R100.11** [M19b] El entregable admite el elemento `{ kind: 'visual', title?, instructions? }`, como mucho uno. `deliverableProblems` lo valida (R46.1): `instructions` tiene como mucho 2000 caracteres.
- **R100.12** [M19b] Al componer el entregable (R46.6), `visual` lanza un turno de agente con `AgentEngine`:
  - Su carpeta de trabajo es una carpeta propia de la ejecución con las copias de los archivos de todos los pasos (R54.3) y las imágenes de las herramientas (R100.6).
  - Solo tiene herramientas de lectura, y sin red ni MCP.
  - Recibe la petición, la última salida de cada paso, la lista de archivos con su paso y su tipo, y las `instructions`.
  - Se le pide un único `resumen.html` autocontenido: CSS en la página, sin scripts externos ni recursos de red, con las imágenes enlazadas por ruta relativa y una tarjeta por modelo 3D.
- **R100.13** [M19b] `resumen.html` se guarda con el resto del entregable (R46.11). `deliverable.done` lleva `visual: { ok, fileName, error? }`. Si el agente no lo escribe o falla, el elemento falla como cualquier otro, y se aplica `onMissing` (R46.8).
- **R100.14** [M19b] La pestaña «Resumen» de la ejecución (R46.15) enseña el resumen visual arriba, en un `iframe` del protocolo `orq-preview` con su CSP (decisión 6), y con «Abrir en grande». Pulsar una tarjeta de modelo 3D dentro del resumen abre el visor de R100.3. Es un enlace `orq-model:<ruta>`: el `iframe` no puede navegar ahí, el proceso principal bloquea esa navegación y avisa a la interfaz con la ruta, después de comprobar que es un modelo de esa ejecución.
- **R100.15** [M19b] Los tokens del agente cuentan como `agent.usage` del nodo Salida y en el presupuesto (R46.9). Con el motor simulado, el resumen es un HTML determinista con una tarjeta por archivo, sin tokens.
- **R100.16** [M19b] Editor, diálogo de ejecutar y asistente (R46.12, R46.14, R46.16): «Resumen visual» se añade y se quita como los demás elementos, y `set_deliverable` acepta `visual`.
- **R100.17** [M19b] En el lienzo, al terminar, la Salida lleva encima una tarjeta con el resultado, como la de archivos de un agente (R54.1):
  - con resumen visual, su miniatura;
  - sin él, la Galería de la ejecución si tiene algo (la primera imagen o modelo y «+N»), y si no, el principio de la respuesta final;
  - si no hay nada, no hay tarjeta.
  Pulsarla abre el resultado en grande. El borde de la tarjeta dice cómo acabó: bien, aceptada por ti o fallida, y entonces con el motivo.

## Escenarios
- **E100.a** *Dado* un agente con el MCP de Blender que exporta `D:\RPG\modelos\cofre.glb`, *cuando* termina su paso, *entonces* el lienzo enseña la ficha 3D, la Galería la incluye, y el visor la muestra girable con sus triángulos y materiales.
- **E100.b** *Dado* un agente que llama tres veces a `look` de Blender, *cuando* se abre su transcripción, *entonces* bajo cada llamada se ve su captura, y la Galería del paso tiene las tres.
- **E100.c** *Dado* un diagrama con entregable `visual`, *cuando* termina, *entonces* «Resumen» enseña una página con las imágenes y una tarjeta por modelo, y al pulsar la tarjeta del cofre se abre el visor 3D.
- **E100.e** *Dado* el diagrama de Blender que exporta el guerrero, *cuando* termina, *entonces* sobre la Salida se ve la miniatura del resultado y al pulsarla se abre en grande.
- **E100.d** *Dado* un agente que devuelve 400 capturas, *cuando* pasa de 300, *entonces* las siguientes salen como «Imagen no guardada: límite de la ejecución» y la ejecución sigue.

## Fuera de alcance
- `.fbx`, `.blend`, `.usd` y animaciones de los modelos (se verá la pose de reposo).
- Vídeo y audio generados.
- Ver archivos que un MCP guarda fuera de la carpeta de trabajo. La pista de R100.10 pide guardarlos dentro.

## Riesgos
- **Peso:** three.js (unos 600 KB) va en el paquete del visor y no en el de la interfaz (decisión 1). Solo se descarga del disco al abrir un modelo.
- **Secretos en capturas:** una imagen no se puede limpiar de secretos como el texto (SPEC-008). Se guarda solo en la carpeta de la ejecución, que no se sube a git (R90.7), y no se manda a ningún servicio.
- **HTML hecho por un modelo:** aislado por la decisión 6. Un test comprueba que el `iframe` del resumen no puede llamar a `window.orquestador` ni pedir nada por red.
