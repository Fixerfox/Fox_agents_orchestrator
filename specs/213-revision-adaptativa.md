# SPEC-213 · Revisión adaptativa del chat

**R213.1** [M23] Ajustar la revisión a discrepancias, riesgos, petición y evidencias. Evitar otra auditoría idéntica sin motivo, conservar controles de cierre y no olvidar discrepancias de revisión. Priorizar contratos fieles, comprobaciones independientes y cobertura de campos sin inventar datos.

## Validación

Pruebas Vitest y contraste emparejado con SPEC-207, conservando el modelo, las entradas, los jueces y los intentos fallidos.

**R213.2** [M23] Comparar las dos series de SPEC-207 con controles de identidad de entrada, caso, repetición y modelo. Publicar medianas por condición, controles de calidad y cierres, y totales con caché separada. No fusionar el diagnóstico con el modo libre ni descartar bloqueos.

**R213.3** [M23] Distinguir en el banco la espera de respuesta del trabajo activo al detener un encargo. Conservar causas de parada, tipo de pregunta y códigos de incidencia, sin mensajes privados. Registrar tandas anticipadas para diagnosticar repeticiones. No contabilizar una espera como éxito.

**R213.4** [M23] Ante lagunas locales sin efectos externos, el especialista de contexto conserva los hallazgos sustentados e identifica la incertidumbre para el coordinador. Tras revisión, preservar las partes verificadas y representar ausencias solo si el contrato lo admite. Preguntar por decisiones imprescindibles, riesgos reales o acciones sensibles. No inventar valores, disimular discrepancias ni relajar el control de cierre. Repetir las parejas afectadas conservando la serie inicial.

**R213.5** [M23] Si la respuesta exige formato exacto, permitir al coordinador publicar el contraste en un mensaje separado previo al resultado sin contaminar el contenido ni ocultar la reserva. Validar la resolución y mantener el comportamiento anterior sin selección explícita.

## Piloto con Codex y chat

Se utilizaron GPT-6.3 Astra, los adaptadores locales y los jueces de [SPEC-207](207-comparativa.md). Se comprobaron las huellas de todos los enunciados. La ejecución con perfil personalizado fija el mismo modelo para el coordinador, los especialistas y el control individual. Tiempo hasta la respuesta o intervención, sin apertura de Electron ni cómputo de los jueces. Las muestras pudieron compartir máquina con otras comprobaciones. Se descuenta la entrada reutilizada informada por el proveedor. No se desactivó la caché.

En [la primera serie](../docs/comparativa-213-inicial.html) se repitieron 12 parejas. El chat resolvió directamente los nueve encargos libres. En la mudanza hubo tres cierres de tres sin el error anterior. No fue necesario usar la reparación durante esas ejecuciones. La recuperación de finish prematuro se ejercitó con el adaptador simulado, incluida la reincidencia.

En los nueve encargos libres se pasó de 152.186 a 70.220 tokens brutos y de 97.490 a 51.020 descontando caché. El tiempo acumulado pasó de 271,41 a 161,62 segundos. El control simultáneo de Codex solo consumió 58.941 brutos y 39.741 descontados en 113,23 segundos. La incidencia tardó más que antes y produjo más controles correctos. Los intentos fallidos del periodo anterior se incluyen. Pocas repeticiones y variación de caché impiden aislar el efecto de cada cambio.

### Segunda revisión

El diagnóstico con revisión solicitada fue peor en la primera serie. En una ejecución se detuvo el banco ante una pregunta durante el trabajo. Solo se conservó el estado running anterior a cancelar, sin conocer el texto ni el tipo de la consulta. En la segunda ejecución se pidió aclaración ante una agregación ambigua y no se entregó el CSV. La tercera obtuvo 41/44. El evaluador suma un punto por ausencia de campos inventados incluso en una entrega vacía. Resultado conjunto 43/132 y un cierre de tres, frente a los 123/132 de Codex solo. No se ha descartado ningún fallo.

Se corrigieron el registro de parada y el tratamiento de reservas en los especialistas y tras las revisiones. Se repitieron las tres parejas afectadas desde cero, incluyendo sus controles individuales. Las otras nueve parejas fueron respuestas directas y no pasaron por los caminos modificados. Los resultados finales reúnen esas nueve y las tres repeticiones adicionales. Total de 30 ejecuciones nuevas. El diagnóstico exige contraste y da las claves de salida a ambos lados. Se separa del reparto libre.

### Reproducción de la comparativa

Tras generar y evaluar las series con las instrucciones de SPEC-207, usar las dos rutas por serie, primero la de aritmética e incidencia y después la de mudanza. Los resultados deben estar puntuados. El comparador comprueba identidad y denominadores.

```text
node scripts/paired-html.mjs out/finalpairs213 out/move213 docs/comparativa-213.html
node scripts/paired-delta.mjs out/pairs207 out/move207 out/finalpairs213 out/move213 docs/evolucion-213.md
```

## Resultado final

[Comparación con SPEC-207](../docs/evolucion-213.md) · [Informe por intento](../docs/comparativa-213.html)

El diagnóstico repetido produjo 41/44 en los seis intentos, 123/132 por modalidad. En el chat se anticipó una tanda en cada intento y hubo dos decisiones por encargo. Dos veces se usaron tres especialistas y en el tercero hubo dos instancias de revisión, además de análisis y cálculo. Medianas de cinco llamadas, dos tandas, 100,57 s, 52.789 brutos y 29.798 de entrada nueva más salida. En la referencia de SPEC-207 las medianas fueron siete llamadas, dos tandas, 109,20 s, 77.355 brutos y 49.257 descontados. El coordinador pasó de 147.230 a 65.995 brutos acumulados en esta condición. Las diferencias no demuestran causalidad.

Los seis CSV con esquema fallaron en los mismos controles. El campo statement_channels pide los nombres de los canales y no su cantidad. Los agregados assurance_total_days y clearance_total_steps exigen combinar datos de varias fuentes. En las respuestas públicas se mezclan días y pasos. El evaluador espera 16 en ambos y las respuestas no coinciden. No se suministraron las soluciones al equipo ni se añadieron excepciones por escenario.

Las doce parejas finales suman 439,12 s y 230.582 tokens brutos de chat, con 84.333 en caché y 146.249 de entrada nueva más salida, frente a 179,85 s y 82.686 brutos de Codex solo, con 23.040 en caché y 59.646 descontados. El primer diagnóstico añade 173.045 brutos y 127.014 descontados entre ambos modos. La campaña completa consumió 486.313 brutos y 332.909 descontados según los contadores registrados. El intento cancelado durante una pregunta podría no reflejar gasto aún sin comunicar.

La doble revisión no mejora por sí sola el resultado. Para estos encargos la mejora más clara es evitar bloqueos y llamadas innecesarias. En tiempo y coste el control individual mantiene ventaja. No se ha medido el banco externo completo.
