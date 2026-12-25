# SPEC-203 · Contexto mínimo de Codex en chat

## Requisitos y aceptación

**R203.1** [M23] Permitir al planificador declarar contextOnly para análisis de solo lectura con datos suficientes. En Codex, sin recursos adicionales ni necesidades de disco, omitir listado, instrucciones de escritura y herramientas de archivos. Mantener preguntas, contexto, skills aplicables y contratos. Volver al perfil normal si existe una dependencia incompatible.

## Validación

Pruebas con Vitest y contraste con las mediciones de SPEC-202. No deducir precios del contador de tokens.
