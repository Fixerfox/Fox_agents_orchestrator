# SPEC-176 · Memoria de archivos verificados

## Requisitos y aceptación

**R176.1** [M23] Al completar un encargo verificado, añadir al recuerdo del coordinador las rutas y operaciones de archivos acreditadas por eventos del motor y resultados revisados. Distinguir creación y modificación. Mantener reservas y vigencia vinculada a las huellas.

**R176.2** [M23] No copiar contexto, texto ni instrucciones privadas. Descartar rutas inseguras, inciertas, de agentes temporales o con alertas de ejecución. Si el único aviso global es una comprobación humana pendiente, conservar esa reserva junto a las operaciones acreditadas sin afirmar que se probó el archivo. Respetar exclusiones de memoria, ámbito de agente y presupuesto.

## Validación

Pruebas positivas y de descarte con agente simulado. Comparar Logística y Oficio con SPEC-175, incluyendo memoria, tandas, consumo bruto, caché y dictámenes. Una ejecución por escenario no acredita una tendencia.
