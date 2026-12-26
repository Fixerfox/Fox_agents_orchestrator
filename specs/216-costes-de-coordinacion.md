# SPEC-216 · Coste de las decisiones del coordinador

**R216.1** [M23] Extender la medición de R170.1 con un desglose opcional por decisión del encargo. Registrar únicamente cifras de entrada, caché incluida, salida, tiempo, longitud de instrucciones y datos enviados y confirmación de reanudación. Medir la solicitud efectiva incluso tras recuperar un hilo perdido. No guardar contenido, credenciales ni identificadores en este desglose, duplicar consumo o incluirlo en los prompts.

**R216.2** [M23] Especializar R209.1 para el catálogo Codex de solo lectura con skills sin MCP ni servidores. Mantener el mismo protocolo entre apertura y avance válido. Conservar respuesta directa, selección por capacidad, contratos, revisión, riesgos, permisos, evidencias, límites y comunicación selectiva. La presencia de una skill en el catálogo no acredita su carga ni aplicación. Las herramientas de archivo siguen sujetas al motor. Mantener el protocolo completo con escritura, servidores, motores mixtos, recuperación, historial, checkpoint o modelos no disponibles. Conservar el protocolo anterior sin skills.

**R216.3** [M23] Calibrar explícitamente una consulta mínima con el modelo del ensayo, sin cambiar el valor por defecto de SPEC-169 ni descontarla del consumo registrado. Validar que el modelo solicitado sea el configurado. Para el banco de SPEC-215 verificar la suma por decisión contra la medida del coordinador, distinguir el hilo confirmado de una solicitud nueva y conservar la compatibilidad con las mediciones previas sin desglose.

## Validación

Repetir las nueve muestras de SPEC-215 con las mismas entradas y criterios. Comparar por modo y por rol, sin mezclar latencia, caracteres y tokens. Informar posibles regresiones de calidad, selección o coste. No ajustar el comportamiento por proyecto ni por los valores de la prueba.
