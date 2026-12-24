# SPEC-143 · Memoria versionada del proyecto

## Contrato y aceptación

**R143.1** [M23] El índice común de chat y diagramas conserva origen, fecha, agente y tarea de preferencias, decisiones, soluciones, recursos, resultados y conversaciones. Para recursos por ruta, preferencias con atributo identificable y decisiones con clave explícita se conserva cada cambio con versión, referencia al sustituto y motivo. Se respeta el orden de incorporación incluso en índices v1.

**R143.2** [M23] Las consultas excluyen versiones sustituidas. Olvidar la vigente no reactiva anteriores. Se mantienen los controles de privacidad, desactivación, separación de proyectos y agentes y el máximo de 300 entradas. El panel distingue versiones.

## Revisión y límites

Una frase ambigua se conserva sin fusionar. Los conceptos similares nunca autorizan sustituir información.

## Estándar de persistencia y lectura

| Campo | Invariante |
| --- | --- |
| id, at, source | Identidad, instante ISO y origen del recuerdo individual |
| agentId, taskId, file | Ámbito privado del especialista y referencias opcionales a tarea y recurso |
| kind, text | Tipo y contenido filtrados por las reglas de SPEC-131 |
| version | Ordinal de una serie identificable en el historial retenido |
| supersededBy, replacementReason | Referencia y causa del cambio. Una referencia cuyo destino se olvidó sigue indicando sustitución |

La clave incluye tipo, agente y atributo dentro del proyecto. Se admiten claves explícitas con separador y preferencias de valor único con ámbito opcional, por ejemplo «Prefiero el color #883322 para los títulos de este proyecto». Las rutas conservan mayúsculas. Los resultados sin clave se deduplican por texto. El índice es una ayuda contextual y nunca sustituye las reglas aprobadas.

La lectura de v1 reconstruye las cadenas de antiguo a reciente y la próxima escritura las materializa. Al recortar se descartan primero versiones sustituidas. Probar dos altas concurrentes, reapertura, cambio de valor, olvido y aislamiento con dos proyectos. El ensayo real se ejecuta con `npm run test:studio -- --recall`.

Las correcciones sucesivas dentro de un mismo mensaje se procesan en orden. Volver a un valor anterior constituye una versión nueva incluso cuando el usuario vuelve a cambiar de opinión en ese mismo mensaje. Una URL en una decisión no define una clave.
