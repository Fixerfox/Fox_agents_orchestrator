# SPEC-184 · Continuidad del coordinador

## Requisitos y aceptación

**R184.1** [M23] Ampliar R170.1 a dos reanudaciones consecutivas del mismo hilo Codex ante tandas nuevas aprobadas. Solo enviar el estado variable vigente. Acumular los incrementos de uso para el turno siguiente, sin sumar dos veces caché ni salida.

**R184.2** [M23] Descartar ante repetición, retroceso, cambios de tareas anteriores, contexto, catálogo, instrucciones, usuario, intervención, hilo distinto o pérdida de sesión. Mantener R170.2 y no reintentar errores de red.

## Validación

Pruebas positivas y de descarte sin proveedor. Repetir Logística y Oficio con los mismos encargos que en SPEC-182. Separar consumo bruto, caché, entrada restante y salida. Comparar duración, tandas, revisiones y controles externos sin inferir tendencias de una sola muestra.
