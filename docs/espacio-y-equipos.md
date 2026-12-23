# Proyectos, biblioteca y equipos

## Empezar

1. Desde Inicio, entra en **Mi biblioteca global** para preparar agentes, skills, contextos y flujos compartidos. Usa el diseñador y los paneles de siempre. La biblioteca se guarda en los datos de la aplicación.
2. En la barra superior, abre **Espacio de trabajo**. Crea un proyecto en una carpeta o abre uno existente. Puedes volver a un proyecto anterior mientras se ejecutan sus tareas. Al cambiar se cierran las terminales y se descartan los borradores sin guardar. Al cerrar explícitamente un proyecto se cancela su trabajo.
3. En **Biblioteca y roles**, guarda el contexto común del proyecto. Por ejemplo, «Usamos Godot 4. Los cambios de equilibrio se prueban en la escena de entrenamiento». Cada agente lo recibe junto a sus instrucciones.
4. Si necesitas adaptar un recurso, elige **Crear variante local**. El proyecto da prioridad al identificador local. También puedes asignar un agente distinto a un rol compartido. **Copiar a global** exige que las dependencias estén disponibles en el destino.
5. Para reproducir la biblioteca en otra fecha, publica una versión desde la biblioteca global y selecciónala en el proyecto. **Últimos cambios** sigue la biblioteca editable. Cada ejecución toma su propia instantánea.

## Encargar una tarea por chat

En un proyecto, abre **Modo autónomo**, selecciona especialistas y describe el objetivo y las pruebas de aceptación. Un ejemplo sería «Diseña los ataques del esqueleto, comprueba los recursos de animación disponibles e implementa solo los ataques con animación. Indica qué pruebas has ejecutado».

El coordinador usa el motor seleccionado en Ajustes. En simulación elige por orden de catálogo y ejecuta una tanda para probar el recorrido sin red. Con IA decide después de cada tanda si necesita más información, si debe delegar o si puede terminar.

| Modalidad | Cuándo se pide aprobación del plan |
| --- | --- |
| Asistido | Antes de cada tanda. Puedes responder con correcciones para que se vuelva a planificar. |
| Semiautónomo | Si hay agentes con permisos superiores a lectura o la decisión puede ser importante. |
| Autónomo | Avanza hasta terminar o alcanzar un límite. Las preguntas y permisos de herramientas siguen activos. |

Se pueden configurar hasta ocho tandas de ocho tareas, cinco niveles de delegación y un presupuesto de tokens. El consumo se conoce al recibir los informes de uso del motor, por lo que un turno ya iniciado puede superar el presupuesto. Una tarea solo puede depender de tandas anteriores. Su responsable tampoco puede delegar en un agente con permisos superiores a los suyos.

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

La interfaz recupera la última conversación de cada proyecto. Tras reiniciar la aplicación, una conversación interrumpida queda detenida. Las ejecuciones permanecen en el historial. Al guardar como flujo se conservan las tareas y el orden por tandas, con todas las tareas de una tanda anterior como predecesoras. Revisa las instrucciones antes de compartirlas, porque pueden contener detalles del proyecto.

## Contexto desde la conversación

Escribe «Guarda contexto para el proyecto para Diseño: usa centímetros» o pulsa **Contexto**. Revisa la duración, el destinatario y el texto antes de confirmar. Si el mensaje es ambiguo, elige el agente en el selector. Puedes consultar, añadir, sustituir o borrar las notas.

- **Proyecto** conserva la nota para futuras tareas tanto en chat como en diagrama. El contexto general también se edita en Biblioteca y roles.
- **Ejecución** se aplica al siguiente equipo o a las siguientes intervenciones de la conversación en espera de aprobación o respuesta. No modifica tareas ya iniciadas ni se copia como contexto al guardar el flujo.
- **Todos** incluye al coordinador. Una nota dirigida se entrega al especialista seleccionado. Su respuesta y los archivos que produzca pueden compartir información con el resto del equipo. Evita guardar secretos.

## Seguimiento y entregas

Antes de aprobar, revisa quién ejecutará cada tarea, su modelo y permisos. En **Equipo en vivo** abre una tarea para consultar sus acciones, resultados y mensajes del supervisor. Las alertas de un intento y la verificación de toda la tanda se muestran por separado. Una comprobación no disponible no equivale a una aprobación.

Las imágenes comunicadas por las herramientas o registradas como archivos de salida aparecen en la galería del chat. Pulsa una miniatura para ampliarla. Escribir una ruta en un mensaje no concede acceso a ese archivo.
