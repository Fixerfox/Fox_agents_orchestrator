# Proyectos, biblioteca y equipos

[Consultar la wiki visual sin conexión](wiki.html) · [Evaluación profesional y bancos externos](evaluacion-profesional.md)

## Empezar

1. Desde Inicio, entra en **Mi biblioteca global** para preparar agentes, skills, contextos y flujos compartidos. Usa el diseñador y los paneles de siempre. La biblioteca se guarda en los datos de la aplicación.
2. En la barra superior, abre **Espacio de trabajo**. Crea un proyecto en una carpeta o abre uno existente. Puedes volver a un proyecto anterior mientras se ejecutan sus tareas. Al cambiar se cierran las terminales y se descartan los borradores sin guardar. Al cerrar explícitamente un proyecto se cancela su trabajo.
3. En **Biblioteca y roles**, guarda el contexto común del proyecto. Por ejemplo, «Usamos Godot 4. Los cambios de equilibrio se prueban en la escena de entrenamiento». Cada agente lo recibe junto a sus instrucciones.
4. Si necesitas adaptar un recurso, elige **Crear variante local**. El proyecto da prioridad al identificador local. También puedes asignar un agente distinto a un rol compartido. **Copiar a global** exige que las dependencias estén disponibles en el destino.
5. Para reproducir la biblioteca en otra fecha, publica una versión desde la biblioteca global y selecciónala en el proyecto. **Últimos cambios** sigue la biblioteca editable. Cada ejecución toma su propia instantánea.

## Encargar una tarea por chat

Abre **Chat** desde Inicio o desde la barra lateral izquierda. Elige un proyecto abierto o reciente, abre una carpeta o crea un proyecto. Si ya estás trabajando en uno, el chat carga su contexto, sus agentes disponibles y su última conversación. Para cambiar, pulsa el nombre del proyecto en la cabecera. La ubicación permite distinguir proyectos con el mismo nombre.

Escribe una pregunta o explica el trabajo que necesitas. Por ejemplo, «Diseña los ataques del esqueleto, comprueba los recursos de animación disponibles e implementa solo los ataques con animación. Indica qué pruebas has ejecutado». El coordinador selecciona los especialistas y reparte las tareas. Puedes añadir indicaciones mientras trabajan o seguir conversando sobre el resultado. Para empezar otro hilo, pulsa **Nuevo chat**.

El coordinador usa el motor seleccionado en Ajustes. La simulación permite probar el recorrido sin red. Con IA, el coordinador puede responder directamente, pedir aclaraciones o delegar en los especialistas. Después de cada tanda comprueba qué falta. Pide aprobación si algún agente tiene permisos superiores a lectura o si la decisión es importante. Puedes contestar con correcciones para que revise el plan.

Pulsa **Conversaciones** para retomar un hilo guardado del proyecto. Los hilos se ordenan por actividad. Para cambiar a otro hilo del mismo proyecto espera a que termine el trabajo o detenlo. Puedes pasar a otros proyectos mientras el equipo sigue trabajando.

Desde el diseñador, **Inicio** abre el selector de proyectos. **Volver al proyecto** conserva el editor y las ejecuciones en curso. El nombre y la ubicación del proyecto de trabajo se muestran en la barra superior y al lanzar un diagrama.

Se pueden configurar hasta ocho tandas de ocho tareas, cinco niveles de delegación y un presupuesto de tokens. El consumo se conoce al recibir los informes de uso del motor, por lo que un turno ya iniciado puede superar el presupuesto. Con `after` se pueden anticipar dependencias que se resuelven en tandas posteriores. El motor comprueba las entradas reales antes de continuar. Su responsable tampoco puede delegar en un agente con permisos superiores a los suyos.

## Cómo se comparte el trabajo

Cada tanda tiene su propia ejecución. **Abrir ejecución** permite ver los eventos y responder preguntas. En una tarea, **Registros de la tarea** muestra JSON con identificador de ejecución, secuencia, ruta, agente e intento. El motor obtiene acciones, archivos, comprobaciones y estados de los eventos. Las declaraciones opcionales del agente se conservan aparte en `declared`. Por ejemplo, puede terminar así.

```text
<handoff>{
  "summary": "Dos ataques disponibles",
  "outputs": {"attacks": ["barrido", "estocada"]},
  "constraints": ["No cambiar los fotogramas de impacto"],
  "requests": ["Animación, confirma si existe una transición a reposo"],
  "suggestedTasks": ["Probar el cambio de ataque en el fotograma 6"]
}</handoff>
```

El coordinador recibe una selección acotada de registros. Puede encargar la consulta a Animación y devolver el resultado al solicitante en otra tarea. Las ramas paralelas comparten resultados tras cerrar la tanda. Los registros completos se reconstruyen a partir de los eventos de la ejecución. Para convertir una decisión en memoria permanente se mantiene la revisión de memoria del proyecto.

La interfaz recupera la última conversación seleccionada en cada proyecto. Tras reiniciar la aplicación, una conversación interrumpida queda detenida. Las ejecuciones permanecen en el historial. **Guardar flujo** exporta solo las tareas del último encargo y conserva su orden por tandas, con todas las tareas de una tanda anterior como predecesoras. Revisa las instrucciones antes de compartirlas, porque pueden contener detalles del proyecto.

## Contexto desde la conversación

Escribe «Guarda contexto para el proyecto para Diseño: usa centímetros» o pulsa **Contexto**. Revisa la duración, el destinatario y el texto antes de confirmar. Si el mensaje es ambiguo, elige el agente en el selector. Puedes consultar, añadir, sustituir o borrar las notas.

- **Proyecto** conserva la nota para futuras tareas tanto en chat como en diagrama. El contexto general también se edita en Biblioteca y roles.
- **Ejecución** se aplica al siguiente equipo o a las siguientes intervenciones de la conversación en espera de aprobación o respuesta. No modifica tareas ya iniciadas ni se copia como contexto al guardar el flujo.
- **Todos** incluye al coordinador. Una nota dirigida se entrega al especialista seleccionado. Su respuesta y los archivos que produzca pueden compartir información con el resto del equipo. Evita guardar secretos.

## Seguimiento y entregas

Pulsa el contador de tokens de un encargo para consultar la entrada, la parte leída de caché y la salida por función. El coordinador cierra el encargo de chat. El supervisor se reserva para diagramas. El historial conserva el desglose de cada encargo que disponga de esos datos. Puedes consultar [cómo se calcula el consumo y qué resultados se comprobaron](consumo-codex.md).

Antes de aprobar, revisa quién ejecutará cada tarea, su modelo y permisos. En el chat, abre la tarjeta de una tarea para consultar sus acciones, resultados y mensajes del supervisor. Las alertas de un intento y la verificación de toda la tanda se muestran por separado. Una comprobación no disponible no equivale a una aprobación.

Las imágenes comunicadas por las herramientas o registradas como archivos de salida aparecen en la galería del chat. Pulsa una miniatura para ampliarla. Escribir una ruta en un mensaje no concede acceso a ese archivo.

## Cómo se reparte la información

El chat conserva un único interlocutor. El coordinador decide si puede contestar con lo que ya sabe o si necesita delegar. Para este diseño se tomó como referencia el [patrón de coordinación de OpenAI](https://openai.github.io/openai-agents-js/guides/multi-agent/) y la [selección de contexto para subagentes de LangChain](https://docs.langchain.com/oss/python/langchain/multi-agent/subagents).

Por ejemplo, pide «Consulta el inventario y pasa a Facturación solo las unidades para calcular el precio». En la tarea de Facturación puedes inspeccionar los registros recibidos. El coordinador puede elegir campos concretos de una entrega anterior, incluso de otro encargo del mismo chat.

```json
{"agentId":"facturacion","task":"Calcula el total a tres euros por unidad","inputs":[{"taskId":"t1","outputs":["unidades"]}]}
```

- En una entrega parcial viajan los campos elegidos, su origen, el estado de revisión y la gravedad y confirmación de los avisos. Los comentarios del supervisor podrían repetir el lote y se quedan en origen. Si falta un campo o no cabe, se detiene el encargo.
- En una entrega completa se incluyen también el resumen y las notas del supervisor dentro del presupuesto de contexto. Sin una selección explícita se siguen las dependencias, sin atravesar una entrega filtrada.
- La selección se aplica a los registros. Los agentes también ven el encargo común del usuario y pueden tener acceso a archivos del mismo proyecto. Usa permisos y contextos dirigidos para controlar ese acceso. Los registros de un hilo no pasan automáticamente a otro.

## Elegir un agente por su MCP

El coordinador conoce el nombre y la descripción de los servidores habilitados de cada agente. Para una operación que necesita un servidor concreto, el plan indica su identificador en `requiredMcp`. En el chat se puede distinguir la asignación del servidor de la llamada realizada. El cliente descubre las herramientas y comprueba el resultado de cada llamada según el [protocolo MCP](https://modelcontextprotocol.io/specification/2025-11-25/server/tools). Una llamada denegada o fallida no cumple el requisito.

Si falta el servidor, el coordinador puede recomendar configurar un agente. También puede proponer un **especialista temporal** para una tarea puntual. Revisa el nombre, las instrucciones y el agente base antes de aprobar. Hereda los permisos y servidores de la base. No se guarda en la biblioteca. Para reutilizarlo en un diagrama crea antes un agente permanente.

## Memoria automática por proyecto

Abre **Chat → Memoria** para buscar recuerdos por tema, archivo o agente, comprobar la fecha y el origen o pulsar **Olvidar**. El interruptor pausa la lectura y el aprendizaje automáticos. **Vaciar memoria** elimina el índice del proyecto. Las conversaciones, los registros de ejecución y las reglas aprobadas en Proyecto se conservan. Si continúas una conversación, su historial sigue disponible en ese hilo.

En un encargo nuevo puedes escribir «Prefiero tonos cálidos para los interiores» o «Usaremos centímetros para los planos». Se reconocen expresiones explícitas en español al finalizar el encargo. Los consejos de los agentes quedan como antecedentes. Para establecer una regla permanente, utiliza la memoria aprobada en Proyecto.

En trabajos con tandas, el chat espera al cierre satisfactorio y la verificación de todas ellas. Los diagramas también aportan recuerdos de pasos revisados en ejecuciones verificadas. Se registran resúmenes, decisiones declaradas en el handoff y archivos observados con su ruta relativa y tarea. Si una comprobación falla y luego pasa, se asocia a la entrega comunicada. No se presupone que una ruta antigua siga existiendo ni que la entrega pruebe la causa del fallo.

- Las preferencias y decisiones generales del usuario se comparten dentro del proyecto.
- El resumen final de la conversación se reserva a la coordinación. Cada agente recupera sus propios antecedentes y no recibe los de otros agentes por esta vía.
- Un chat con contexto temporal queda fuera del aprendizaje automático. También puedes escribir «No lo memorices» en el encargo o pausar la función antes de empezar.
- Los recuerdos se seleccionan por términos comunes, sin distinguir acentos, y por recencia. Se incluyen hasta seis, con un máximo de 1.800 caracteres dentro del presupuesto de memoria disponible. Los trabajos ya iniciados conservan su instantánea.
- El índice local guarda los últimos 300 recuerdos distintos en `.orquestador/memory/recall.json`. Se alimenta con trabajo nuevo. No analiza retroactivamente todos los chats ni llama a otro modelo para clasificar el historial.

Un resumen puede contener datos del proyecto. Revisa los recuerdos antes de compartir la carpeta. La detección automática de posibles secretos tiene límites.

## Cómo decide el orquestador a quién llamar

El coordinador puede resolver una pregunta en el chat con lo que ya sabe. Si necesita trabajar en el proyecto o consultar una fuente, elige especialistas entre los habilitados en **Equipo y permisos**. Puede proponer una especialización temporal para un encargo. Se revisan sus instrucciones antes de aprobarla y conserva las capacidades de su agente base.

Las tareas sin dependencias pueden ejecutarse en paralelo dentro de las plazas disponibles. Para comparar, combinar o revisar resultados, el coordinador espera a la tanda siguiente. En las tarjetas puedes comprobar el modelo, la dificultad y el motivo que comunicó el coordinador.

### Seleccionar modelos

Abre **Equipo y permisos → Modelos por dificultad** antes de enviar el encargo. Puedes reservar un modelo para extracción y formato y otro para tareas complejas. Las tareas normales conservan la configuración del especialista. En automático, el coordinador puede elegir otro modelo ya configurado en el equipo seleccionado para el mismo motor. Si solo hay un modelo de trabajo, se conserva. La selección se aplica al paso y no cambia la ficha del agente. Comprueba que tu cuenta tenga acceso al modelo elegido. Si el proveedor lo rechaza explícitamente por falta de acceso o compatibilidad, se excluye durante el resto del encargo. El coordinador puede volver al modelo de la ficha si es distinto y queda margen para otra tanda. La selección de un modelo alternativo no modifica tu configuración general.

### Segunda opinión y recuperación

Para solicitar un contraste, puedes escribir «Encarga el cálculo a Logística y pide a Auditoría que lo compruebe por separado». El segundo especialista debe ser distinto y de solo lectura. Recibe una entrega de la primera tarea y puede señalar discrepancias. El coordinador explica cómo las resuelve o pregunta cómo proceder. El supervisor mantiene sus propias revisiones.

Tras una tanda fallida o rechazada, el coordinador puede sustituir las tareas con una estrategia distinta una vez por encargo. La tanda nueva consume el presupuesto y las tandas restantes. Se conserva el historial y se excluyen las salidas rechazadas de los resultados utilizables. Una cancelación no activa otro intento. Si hubo herramientas, archivos o permisos de escritura, comprueba los efectos del intento anterior antes de aprobar la propuesta. El cambio de estrategia no deshace operaciones ya realizadas.

La recuperación es por tanda completa. No se puede guardar como flujo una secuencia que contenga una tanda fallida o rechazada. Para probar de nuevo con otros límites, envía un encargo nuevo.

## Seguimiento visual del chat

Al empezar la primera tanda, abre **Mapa de agentes**. Selecciona una tarea para ver qué recibió, qué produjo y qué pasos dependen de ella. El árbol indica quién delegó. Los enlaces permiten seguir también resultados compartidos entre ramas. **Decisiones** filtra por agente o texto y permite saltar al paso correspondiente.

Durante el trabajo puedes enviar hasta tres indicaciones de 1.500 caracteres por tarea. Se agrupan en un turno adicional del agente antes de revisar su entrega. Ese turno consume presupuesto. La etiqueta de envío confirma que la petición incluyó la indicación. Comprueba en el resultado si se aplicó. Si el agente pregunta, responde desde la conversación.

En **Archivos** selecciona una ruta y las entregas que quieras comparar. Se compara una copia por paso, no cada edición intermedia. Si solo existe el archivo actual, se puede consultar por separado. Los formatos compatibles incluyen texto, imágenes y modelos GLB, glTF, OBJ y STL.

## Presupuesto del chat

El chat empieza sin límite de tokens. En **Equipo y permisos → Límites por encargo** puedes escribir un máximo de 100 a 5.000.000. Borra la cifra para quitarlo. El consumo se registra también sin límite. Los límites de mensajes, tandas, profundidad y permisos siguen vigentes. Un cambio se aplica antes de enviar el encargo y no altera los encargos terminados.
