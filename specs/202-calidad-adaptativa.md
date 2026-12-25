# SPEC-202 · Evaluación adaptativa de calidad

## Requisitos y aceptación

**R202.1** [M23] Separar conformidad estricta, resultados externos, correcciones motivadas y repeticiones sin evidencia. Clasificar una corrección por discrepancia previa, autor y entrega posterior. No declarar resuelto un defecto sin control externo. Comparar varias muestras con SPEC-197, incluyendo caché, tiempos, decisiones, tandas, memoria y fallos.

## Validación

Pruebas positivas y de descarte con Vitest y evaluación real de Oficio y logística en SPEC-202. Mantener el cierre en el coordinador y los controles independientes de calidad.

## Diseño de la comparación

Tres pares alternos en proyectos temporales distintos, con Electron, MCP y Codex, perfil equilibrado y los mismos objetivos y especialistas que SPEC-197. Se conserva el control estricto del reparto original. El análisis distingue los controles externos del producto de las decisiones que tomó el equipo. Una corrección motivada requiere discrepancia registrada por el auditor, vínculo con el autor revisado y entrega del autor posterior. Una repetición se identifica por el mismo texto de tarea o una nueva revisión del mismo origen. Las marcas son indicios, sin verificación automática de la corrección.

Para logística se comparan las tres muestras previas. En Oficio se toma como referencia de la última versión la pareja 4 y 5 de SPEC-197, posterior al arreglo del contexto. Se incluye por separado la serie 1 a 3, previa al arreglo. Las medianas de cada columna son independientes. No se combinan muestras de ambas versiones. El reloj comienza con el envío y excluye el arranque de Electron, las comprobaciones externas y las consultas posteriores.

El consumo bruto suma entrada y salida. Entrada nueva más salida descuenta los tokens de entrada reutilizada reportados por el proveedor. No se deshabilitó la caché ni se calculan precios. El comando `node scripts/compare-runs.mjs base1.json base2.json -- nueva1.json nueva2.json nueva3.json` conserva cada muestra y mide medianas, dispersión, resultado estricto y controles de navegador. Los contadores opcionales solo se agregan cuando todas las muestras de la serie los declaran.

## Logística

| Muestra | Tiempo (s) | Brutos | Caché | Salida | Nueva + salida | Tandas | Decisiones | Control |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Mediana 197 | 59,462 | 46.941 | 10.874 | 2.887 | 36.067 | 3 | 2 | 3/3 |
| 202-1 | 63,639 | 47.527 | 11.032 | 2.691 | 36.495 | 3 | 2 | Pasa |
| 202-2 | 56,386 | 47.599 | 18.712 | 2.771 | 28.887 | 3 | 2 | Pasa |
| 202-3 | 55,840 | 47.644 | 14.872 | 2.782 | 32.772 | 3 | 2 | Pasa |

Tiempo mediano −5,2 %, brutos +1,4 % y entrada nueva más salida −9,1 %. Las doce tareas incluyeron contratos tipados. Los tres controles independientes confirmaron transferencias, 49 unidades facturadas, 4 pendientes, 77.216 céntimos de total y 64.716 de saldo.

## Oficio

| Muestra | Tiempo (s) | Brutos | Caché | Salida | Nueva + salida | Tandas | Decisiones | Control |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Mediana 197 (1–3) | 241,937 | 122.150 | 46.045 | 15.155 | 78.259 | 3 | 3 | 1/3 |
| Mediana 197 (4–5) | 247,008 | 124.017 | 46.993,5 | 16.222 | 77.023,5 | 3,5 | 2,5 | 1/2 |
| 202-1 | 195,429 | 104.214 | 42.895 | 13.862 | 61.319 | 3 | 2 | Pasa |
| 202-2 | 215,938 | 107.219 | 39.917 | 15.509 | 67.302 | 3 | 2 | Pasa |
| 202-3 | 229,377 | 93.806 | 27.799 | 16.445 | 66.007 | 3 | 2 | Pasa |

Frente a la pareja de la última versión, las medianas de tiempo, brutos y entrada nueva más salida bajan un 12,6 %, 16,0 % y 14,3 %. Frente a las tres muestras iniciales bajan un 10,7 %, 14,7 % y 15,7 %. Las doce tareas incluyeron contratos. Los tres integradores recibieron los campos de los dos predecesores y los tres auditores revisaron de forma independiente los cuatro archivos. Cada auditor distinguió riesgos de verificaciones futuras.

Cada web pasó 72 combinaciones por anchura a 390 y 1440 px, 432 en total. Se contrastaron teclado, reinicio y filtro. Se probó además la regresión del cuarto Oficio anterior. La entrada 1e1 se limitó a tres plazas y 59,85 € en los seis casos. La revisión de los especialistas fue estática. Los controles de navegador se ejecutaron fuera del encargo, sin lector de pantalla. No hay una medida objetiva de equivalencia estética entre diseños.

## Memoria, límites y contabilidad

En los tres pares el chat posterior recordó el prefijo actualizado, respondió a una paráfrasis y recuperó el saldo correcto. El proyecto aislado ignoró la preferencia. En Oficio identificó los cuatro archivos y el alcance estático de la auditoría. Los seis encargos terminaron sin reintentos, intervención ni supervisor independiente. Hubo una reanudación del coordinador en cada uno. Ningún especialista necesitó corregir o repetir, y no hubo consultas adicionales. Por tanto, las consultas selectivas y la continuidad de especialistas se validan con pruebas simuladas. El gasto de una corrección real no se puede inferir de esta serie.

Los encargos suman 448.009 tokens brutos, 155.227 de entrada reutilizada y 292.782 de entrada nueva más salida. La memoria añade 49.442 brutos y 11.520 reutilizados. Total de 497.451 brutos y 330.704 después de descontar la entrada reutilizada. Las muestras son pequeñas y la referencia de Oficio incluye una corrección legítima. Las diferencias no demuestran causalidad.
