# SPEC-207 · Comparación emparejada de Codex y chat

**R207.1** [M23] Comparar Codex solo sin herramientas y chat real por MCP con la misma entrada pública y modelo explícito, sin memoria previa. Alternar orden por pareja, aislar sesiones, registrar modelo, latencia, entrada, caché incluida, salida, llamadas, tandas, agentes y decisión final. No inferir ejecuciones en frío, costes ni superioridad estadística de una muestra pequeña.

**R207.2** [M23] Adaptar el experimento 4 de OrchestrateBench con semillas reproducibles, idéntico enunciado de descomposición, parser y puntuador originales. Separar resultado final, fidelidad y pasos. No confundir pasos escritos con delegaciones.

**R207.3** [M23] Adaptar WorkflowArena OPS con entrega CSV y verificador original separado del modelo. Compartir la misma transcripción obtenida por el canal NPC y políticas seleccionadas, sin incluir respuestas de referencia. Separar calidad de contenido de comprobaciones de proceso no atribuibles a los participantes. Contabilizar entregas ausentes y preguntas sin sustituir el resultado.

## Validación

Pruebas sin proveedor sobre métricas, aislamiento y formatos. Varias parejas reales por banco. Documentar versiones y diferencias con los protocolos completos.

**R207.4** [M23] Separar del piloto ciego un diagnóstico asistido con esquema de campos sin valores y petición de comprobación independiente. Mantener el mismo texto en ambos modos. Registrar si se delega de verdad y no atribuir al modelo las decisiones exigidas por el enunciado.

**R207.5** [M23] Repetir el modo libre con otro espacio de WorkflowArena (mudanza de oficina), sin plantilla de respuesta, con estado y evaluador propios. No sumar aciertos de ejercicios con denominadores distintos.

**R207.6** [M23] Generar una comparativa HTML autónoma en español, con medianas y detalle de cada muestra, calidad acumulada y aclaraciones sobre controles y caché. No incrustar las respuestas ni la referencia del evaluador.

## Protocolo del piloto

Se comparan sesiones nuevas de GPT-6.3 Astra, con el esfuerzo por defecto del proveedor y sin reanudar entre muestras. Codex solo usa el adaptador de una consulta sin herramientas. El chat usa el coordinador de escritorio real por MCP en automático con perfil personalizado, dos tareas simultáneas y hasta cinco tandas. Se fija también el modelo de tareas simples y complejas. Análisis, cálculo, integración y revisión tienen permisos de lectura, sin MCP de proyecto. El contexto del sistema y la facultad de delegar son distintos por diseño. Se comprueba el identificador de modelo configurado y la huella del enunciado por pareja. La API no atestigua el servidor físico. El primer intento con GPT-5.4 fue rechazado antes de producir una respuesta y quedó excluido.

El cronómetro empieza justo antes del envío y termina al recibir el resultado o la intervención. Excluye la apertura de Electron y el verificador. La caché observada se resta de la entrada para informar de la parte nueva. No se fuerza un arranque frío. La salida se suma en ambos recuentos. Se alterna el primer modo por repetición. Algunas series coincidieron en la máquina. Las repeticiones son pocas y no constituyen una prueba de significación. Se informa también de la calidad por muestra para no ocultar la variabilidad.

- [OrchestrateBench](https://github.com/anote-ai/Research-OrchestrateBench/tree/5c3738c19d99cbe9aa152b0ea9b7d903ea4f93db), experimento 4, semillas 0, 1 y 2. Se extraen del código original las cuatro funciones de generación, enunciado, lectura de pasos y puntuación. Misma política de descomposición para ambos. No se replica el límite de salida del cliente de referencia. Se mide descomposición escrita, no recuperación ante fallos.
- [WorkflowArena](https://github.com/Einsia/WorkflowArena/tree/1232e957728e45adb3d2e7d2c45768950cd68333), OPS-015 y OPS-013. Se usan el canal NPC y el evaluador original de cada ejercicio con Python local. Al no disponer de Docker, se sustituyen exploración e interacción libre por las últimas respuestas de todas las consultas hasta estabilizarse y seis políticas por caso. El canal se recorre automáticamente y puede repetir preguntas antes de tiempo. Los controles de proceso y protección no deben interpretarse como decisiones de los participantes. Se evalúan solo los controles G de contenido y estructura sobre el CSV literal devuelto en chat. Se excluyen del enunciado los archivos del juez.
- El diagnóstico adicional reutiliza OPS-015. Tras observar discrepancias de nombres se entregan las claves del evaluador sin valores ni fórmulas. Se pide contraste independiente y, si hay equipo, reparto del cálculo y la revisión. Esta condición cambia dos variables y se informa aparte. No permite atribuir su mejora únicamente a la delegación.
- El número de llamadas del chat usa decisiones y registros de consumo de los especialistas, no peticiones HTTP internas del proveedor. Una respuesta directa tiene cero tandas y al menos una decisión. Una intervención pendiente se puntúa como entrega ausente. El grado de cumplimiento de campos no mide la utilidad semántica de un nombre alternativo rechazado por el verificador.

## Reproducción

Usar clones de los repositorios anteriores que contengan los commits fijados. Los scripts de extracción copian o comprueban los archivos en out. Revisar los verificadores de terceros antes de ejecutarlos. Se requieren Python 3, Node, las dependencias del monorepo y Codex autenticado. Preparar directorios nuevos por serie. El lanzador continúa muestras ya guardadas con el mismo enunciado y modelo. Cada invocación real consume tokens.

```text
node scripts/paired-source.mjs RUTA_WORKFLOWARENA RUTA_ORCHESTRATEBENCH
node scripts/paired-source.mjs RUTA_WORKFLOWARENA RUTA_ORCHESTRATEBENCH --relocation
python scripts/paired-reference.py prepare out/serie
python scripts/paired-reference.py schema out/serie
python scripts/paired-reference.py prepare out/mudanza --relocation
npm run build:desktop
node scripts/paired.mjs out/serie
node scripts/paired.mjs out/mudanza --relocation
python scripts/paired-reference.py grade out/serie
python scripts/paired-reference.py grade out/mudanza --relocation
node scripts/paired-summary.mjs out/serie
node scripts/paired-summary.mjs out/mudanza --relocation
node scripts/paired-html.mjs out/serie out/mudanza out/comparativa.html
```

Para R207.6, desglosar además tokens brutos de coordinación y especialistas en cada ejecución de chat y los totales de las dos modalidades, manteniendo aparte las entradas leídas de caché.

## Resultados

[Informe de las 24 muestras](../docs/comparativa-207.html). Los nueve pares sin plantilla acumulan 109,03 s y 58.984 tokens brutos con Codex solo frente a 271,41 s y 152.186 con el chat. Descontando la caché son 35.944 y 97.490 respectivamente. La suma de duraciones no equivale al tiempo de pared de la serie.

- Aritmética. Acierto final y fidelidad completos en ambos modos. Ninguna delegación.
- Incidencia sin plantilla. El chat sumó 47/132 y Codex 32/132. El chat solo ganó una de las tres parejas y resolvió directamente las tres.
- Mudanza. El chat obtuvo 14/40 con tres especialistas. En los otros dos intentos bloqueó un cierre sin tanda previa. El verificador otorgó un punto de estructura en cada CSV vacío por no inventar campos. El total fue 16/120 frente a 78/120 de Codex solo. Revisar la diferencia entre answer y finish en el primer turno antes de plantear cambios en producción.
- Incidencia con plantilla y comprobación. El equipo hizo cuatro decisiones y tres llamadas de especialistas en dos tandas. En las tres repeticiones eligió cálculo, análisis y revisión. Los tres coordinadores sumaron 147.230 tokens brutos de 232.099. La calidad fue 120/132 frente a 122/132 con Codex solo. Varios indicadores mezclaban pasos y días en los datos suministrados. La referencia exige una interpretación concreta. Evitar extrapolar las puntuaciones al resto del catálogo.

No hubo ningún CSV perfecto. No se modificó el motor para favorecer estos escenarios.
