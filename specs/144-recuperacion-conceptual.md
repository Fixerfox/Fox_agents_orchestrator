# SPEC-144 · Recuperación por conceptos

## Contrato y aceptación

**R144.1** [M23] El ranking local relaciona vocabulario equivalente en español para acciones, recursos y errores sin enviar datos fuera del proyecto. La coincidencia literal pesa más que una expansión.

**R144.2** [M23] Se filtran ámbito y vigencia antes de puntuar y se respetan seis entradas y 1800 caracteres.

## Revisión y límites

El léxico es limitado. Probar paráfrasis sin palabras comunes y un candidato literal competidor.

## Algoritmo y aceptación

Normalizar acentos y separar términos únicos. Cada coincidencia directa suma cuatro puntos y un concepto equivalente suma dos sin duplicar la misma palabra. A igualdad se conserva el orden del índice. Las preferencias y decisiones de proyecto tienen prioridad contextual. No requiere proveedor de vectores ni llamadas de red. Una consulta sobre «avería» debe encontrar «bug» sin recuperar versiones sustituidas.

Cuando una coincidencia identifica una tarea, recuperar también decisiones, soluciones y recursos de esa tarea con prioridad secundaria. La relación exige coincidencia de origen, tarea y agente, nunca solo de identificador de tarea. Se aplica tras el filtro de privacidad y no se encadena.
