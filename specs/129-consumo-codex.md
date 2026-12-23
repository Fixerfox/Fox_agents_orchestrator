# SPEC-129 · Consumo de Codex y control de calidad

**R129.1** [M23] El adaptador de Codex evita añadir al contexto el catálogo automático de skills del equipo local. Conserva el modelo, su esfuerzo, el aislamiento, las herramientas autorizadas y las instrucciones, skills y contexto suministrados por el orquestador. No modifica la configuración global de la persona.

**R129.2** [M23] Las comparativas usan la entrada total informada por el SDK, la parte leída de caché y la salida, sin duplicar la caché ni el razonamiento. Se mantienen los mismos presupuestos, herramientas, revisiones y verificaciones. La prueba real opcional contrasta selección, traspaso parcial, resultados y dictámenes con las mismas entradas y datos sintéticos.

**R129.3** [M23] La evaluación de calidad incluye un control correcto y otro incorrecto con evidencia verificable. Se comprueba que el supervisor distingue los dos casos y se registran los costes y la verificación final. Se comprueba automáticamente la lógica de la comparación sin llamar al proveedor en la suite normal.

**R129.4** [M23] Con el SDK y CLI 0.180.0, las continuaciones de la misma consulta tras una herramienta informan del uso acumulado del hilo. Cada hilo se abre para una sola consulta del orquestador. Se usa el último acumulado disponible por hilo, incluido al llegar al límite de turnos. Se distinguen las lecturas y escrituras de caché como subconjuntos de la entrada, sin sumarlas de nuevo. No se modifica la contabilización de otros motores.

**R129.5** [M23] Solo para consultas de decisión de un único turno con instrucciones propias y sin herramientas se utiliza una instrucción base de análisis en lugar del perfil de programación de la CLI. El perfil se limita a ese proceso, no contiene datos del proyecto ni del usuario y se retira al terminar o fallar. Se mantienen íntegros los criterios de revisión, las evidencias y los encargos de la aplicación. Los agentes, el asistente y la confirmación que necesitan herramientas conservan su perfil de trabajo.

**R129.6** [M23] La prueba de varios pasos mide dos ramas en paralelo, una combinación y una revisión independiente del cálculo. Contrasta los datos de las ramas, los topes, el redondeo y las dependencias contra una referencia calculada fuera de la IA. La prueba rechaza tanto un total equivocado como un dictamen ausente. Se conserva la prueba de índice de combate por chat y diagrama.

**R129.7** [M23] Al comprobar una ejecución con archivos modificados, el verificador final recibe una muestra acotada del diff disponible en la carpeta final y un resumen breve de la revisión. Los trata como datos, oculta secretos y conserva los problemas de cada paso con su propio espacio. La muestra no se guarda en los registros de entrega ni se envía a otros agentes. La ausencia o el recorte de un diff no demuestran por sí mismos que la tarea fallara o se cumpliera. La confirmación solo debe citar como problemas los incumplimientos solicitados que sigan vigentes tras la lectura. Se mantienen los umbrales y se prueban los casos con y sin evidencia.

**R129.8** [M23] Tras una tarea completada el coordinador puede comprobar qué selección de campos se entregó, sin duplicar los valores ni las notas del supervisor en el historial del plan. La prueba contrasta el resumen con la petición recibida. No se presenta una tarea pendiente como entrega.
