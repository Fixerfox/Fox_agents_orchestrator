# SPEC-197 · Variabilidad de las mediciones

## Requisitos y aceptación

**R197.1** [M23] Medir al menos tres veces cada escenario con controles externos. Informar de muestras individuales, dispersión, éxito y variación de medianas sin ocultar fallos. Distinguir el resultado de navegador del control completo del encargo y conservar el motivo de rechazo disponible. Separar consumo bruto, caché y entrada nueva más salida.

## Validación

Vitest y comparación de Oficio y logística con SPEC-193. El control de calidad se mantiene independiente de la medición de tokens.

## Método

Se compara la referencia individual de SPEC-193 con tres muestras por escenario. Proyectos temporales distintos, mismo encargo, equipo y perfil equilibrado, mediante MCP de Electron y Codex. Se alternan logística y Oficio. Los tiempos se miden desde el envío del encargo, sin incluir arranque, controles externos ni preguntas de memoria. Hubo dos esperas agotadas al arrancar Electron antes de enviar el encargo. Tras ellas se desactivó la aceleración gráfica del proceso de prueba desde el primer Oficio. No se modificaron los criterios de aceptación.

El navegador verifica 72 combinaciones de plazas en cada anchura (390 y 1440 px), teclado y reinicio. El control estricto exige además las tres tandas previstas con cuatro especialistas, contratos transferidos, revisión independiente y ausencia de incidencias declaradas. La auditoría del agente es estática. Los ensayos de navegador son independientes y no incluyen lector de pantalla. El supervisor de diagramas queda fuera del chat.

El comando `node scripts/compare-runs.mjs base.json -- uno.json dos.json tres.json` conserva cada muestra válida, aunque no pase el control, y devuelve código distinto de cero ante fallos. Presenta mínimo, mediana, máximo, desviación absoluta mediana y variación porcentual frente a la mediana de referencia. Los porcentajes sin base positiva quedan sin definir. Las medianas por columna pueden corresponder a muestras diferentes.

## Serie inicial

| Encargo | Tiempo (s) | Brutos | Caché | Entrada nueva | Salida | Nueva + salida | Tandas | Decisiones | Control estricto |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Logística 193 | 66,644 | 47.162 | 14.701 | 29.243 | 3.218 | 32.461 | 3 | 2 | Sí |
| Logística 1 | 80,670 | 46.891 | 6.962 | 37.042 | 2.887 | 39.929 | 3 | 2 | Sí |
| Logística 2 | 58,396 | 47.189 | 14.714 | 29.696 | 2.779 | 32.475 | 3 | 2 | Sí |
| Logística 3 | 59,462 | 46.941 | 10.874 | 33.163 | 2.904 | 36.067 | 3 | 2 | Sí |
| Oficio 193 | 236,865 | 95.024 | 27.259 | 50.256 | 17.509 | 67.765 | 3 | 2 | Sí |
| Oficio 1 | 241,937 | 122.150 | 35.271 | 71.724 | 15.155 | 86.879 | 3 | 4 | No |
| Oficio 2 | 270,903 | 145.715 | 67.456 | 60.399 | 17.860 | 78.259 | 4 | 3 | No |
| Oficio 3 | 187,265 | 100.580 | 46.045 | 41.738 | 12.797 | 54.535 | 3 | 2 | Sí |

La mediana de logística mejora un 10,8 % en tiempo y un 0,5 % en tokens brutos. La entrada nueva más salida empeora un 11,1 %. El saldo, las transferencias y los importes pasan en las tres muestras. Oficio tarda un 2,1 % más en la mediana, con un 28,5 % más de tokens brutos y un 15,5 % más al excluir la entrada reutilizada. Ningún agente requirió reintentos técnicos o intervención humana. El segundo Oficio repitió la auditoría como nueva tarea.

Los tres Oficio pasan los 144 casos y teclado. El primero declaró la verificación futura de navegador como incidencia, lo que impidió anticipar. El segundo perdió la vista del veredicto y requirió una cuarta tanda. El tercero pasó el control completo. Se conservan los dos fallos. La repetición de la proyección tras R195.2 solo cambió la tercera tanda del segundo Oficio en estas seis muestras.

En los tres pares las consultas posteriores recuperaron el prefijo vigente, su actualización y paráfrasis, el saldo de 64.716 céntimos, los cuatro archivos y el alcance estático de la auditoría. El proyecto aislado ignoró la preferencia. Estos controles sumaron respectivamente 16.204, 16.369 y 16.532 tokens brutos adicionales.

Los tokens brutos incluyen la caché. Se resta la entrada reutilizada para calcular entrada nueva más salida, sin forzar una ejecución en frío. La muestra histórica única no permite atribuir los cambios a una optimización aislada.

## Verificación posterior de R195.2

Dos Oficio adicionales con la corrección. Por separado de las tres muestras anteriores.

| Muestra | Tiempo (s) | Brutos | Caché | Entrada nueva | Salida | Nueva + salida | Tandas | Decisiones | Control estricto |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Oficio 4 | 300,666 | 158.315 | 62.639 | 76.857 | 18.819 | 95.676 | 4 | 3 | No |
| Oficio 5 | 193,350 | 89.719 | 31.348 | 44.746 | 13.625 | 58.371 | 3 | 2 | Sí |

Ambos pasaron los 144 casos, el teclado y el reinicio, sin intervención ni reintentos técnicos. El cuarto detectó una incidencia de normalización de cantidades en notación científica. El coordinador recibió la evidencia de la auditoría y asignó la corrección al integrador. La prueba externa confirmó que introducir 1e1 respeta el cupo de tres plazas y muestra 59,85 € en los dos tamaños. Es una desviación del recorrido fijo con una corrección útil. La quinta muestra respetó el plan. Ninguna repitió la auditoría. El chat posterior conservó los archivos y el alcance de la revisión en ambos casos.

La mediana de estas dos muestras es 247,008 s, 124.017 tokens brutos y 77.023,5 de entrada nueva más salida. Frente a SPEC-193 son aumentos del 4,3 %, 30,5 % y 13,7 %. El coste de la corrección real y el tamaño de muestra impiden extrapolar una mejora general. No se debe desactivar una revisión legítima para mejorar el indicador de tandas.

## Consumo acumulado de la campaña

Los ocho encargos suman 757.500 tokens brutos, 275.309 reutilizados y 482.191 de entrada nueva más salida. Las consultas de memoria añadieron 60.752 brutos, con 19.200 reutilizados. El total medido es de 818.252 brutos y 523.743 tras descontar la entrada en caché. No incluye el trabajo de desarrollo ni equivale a una factura.
