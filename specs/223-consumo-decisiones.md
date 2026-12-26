# SPEC-223 · Entender el consumo de cada decisión del chat

**Estado** Implementada · **Hito** M24 · **Prioridad** P2, media

## Problema verificado

[TeamPanel](../packages/ui/src/shell/TeamPanel.tsx) abre [ChatUsage](../packages/ui/src/shell/ChatUsage.tsx), que ya presenta consumo por rol, reintentos y un simulador de tarifas. Desde SPEC-216, [TeamChat](../packages/core/src/execution/team.ts) también admite `coordination.turns`. El detalle por decisión todavía no llega al panel. Los encargos anteriores guardados en `usageHistory` pueden tener únicamente el agregado.

## Recorrido

**Antes.** Una persona ve cuánto gastó Coordinación, pero no puede identificar desde el chat qué decisión exigió más tokens o si el hilo se reanudó.

**Propuesta.** En «Consumo del encargo» despliega «Decisiones de coordinación». Compara la entrada nueva, la caché, la salida y el tiempo de cada consulta. Consulta los detalles técnicos de una fila sin dejar la conversación.

## Requisitos

**R223.1** [M24] Añadir al panel actual una sección desplegable ordenada por decisión. Mostrar número de orden, tiempo de consulta, reanudación confirmada, entrada total, parte leída de caché, salida y total bruto. Los datos no identifican una fase funcional. Evitar etiquetar una consulta como planificación, reparación o cierre sin evidencia explícita. Si hay varias mediciones y el desglose cuadra, mostrar los tokens brutos en una escala común junto a cada cifra para comparar las decisiones de un vistazo.

**R223.2** [M24] Explicar y calcular bruto como entrada más salida, y entrada nueva más salida como bruto menos caché leída. Mostrar la caché como parte de la entrada. Los importes de las filas ya están incluidos en Coordinación. Distinguir la reanudación del hilo del uso de caché. La suma de tiempos de consulta no se presenta como duración del encargo.

**R223.3** [M24] Si faltan decisiones o las cifras no concuerdan con el agregado de Coordinación, conservar el total informado y mostrar «Desglose parcial». Omitir cálculos derivados de datos inválidos. En un historial sin mediciones por decisión, indicar «Sin desglose por decisión» sin fabricar filas ni asignar ceros. Al cambiar de encargo, nunca mostrar las mediciones del siguiente en el anterior.

**R223.4** [M24] En el detalle opcional identificar por separado la longitud de las instrucciones y de los datos enviados en unidades UTF-16. No convertirlas a tokens. Evitar exponer prompts, identificadores de sesión, rutas, referencias privadas o claves. No añadir consultas al proveedor ni persistir un segundo historial.

**R223.5** [M24] Permitir abrir y cerrar el detalle con teclado, conservar el foco al actualizar cifras y proporcionar encabezados y unidades accesibles. A 1024 × 720 y con zoom al 150 %, todas las cifras y acciones deben ser alcanzables sin desplazamiento horizontal de la ventana.

## Límites

Se reutilizan el panel de consumo y los datos ya disponibles. No cambiar presupuestos, facturación, simulación de tarifas, selección de agentes o comportamiento del motor. El desglose de decisiones corresponde al coordinador. Las tareas de especialistas conservan sus propias métricas.

## Aceptación y pruebas

- En [decision-usage.test.tsx](../packages/ui/test/decision-usage.test.tsx), usar dos decisiones simuladas con entradas de 100 y 80, lecturas de caché de 40 y 65 y salidas de 10 y 5. Verificar 195 brutos, 105 de caché y 90 de entrada nueva más salida. Con 30 tokens de especialistas, el total del encargo debe seguir siendo 225.
- Probar una fila con caché sin reanudación y otra con reanudación sin caché. Simular una discrepancia de totales, una fila inválida, un historial antiguo y un cálculo local sin decisiones. Verificar ausencia de cifras inventadas y de lecturas adicionales de la API.
- En Electron con datos simulados, abrir el detalle por teclado, actualizar una fila, cambiar de conversación y volver. Comprobar foco, lectura de encabezados y ausencia de desbordamiento de la ventana. Consumo esperado de IA de las pruebas, cero tokens.

## Verificación

Las cuatro pruebas de [decision-usage.test.tsx](../packages/ui/test/decision-usage.test.tsx) cubren el contador en el panel real de chat, el historial sin detalle, la protección de datos, la actualización con foco y la coherencia de las cifras. En Electron se abrió el panel con datos simulados a 1024 × 720, se desplegaron y cerraron las decisiones con Intro y se consultaron los tamaños de las solicitudes. Tanto al 100 % como al 150 % de zoom, la ventana y el panel conservaron todo el ancho del contenido sin desplazamiento horizontal. No hubo consultas al proveedor.
