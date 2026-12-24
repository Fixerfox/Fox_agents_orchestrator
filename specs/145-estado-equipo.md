# SPEC-145 · Estado compartido del equipo

## Contrato y aceptación

**R145.1** [M23] Al cerrar una tanda se guarda un resumen acotado de tareas, decisiones, bloqueos y evidencias trazables al registro original. El coordinador lo recibe junto al objetivo.

**R145.2** [M23] Los agentes siguen recibiendo únicamente los registros seleccionados. Los hilos antiguos siguen siendo legibles.

## Revisión y límites

El resumen es informativo y nunca concede permisos ni sustituye las entregas.

## Persistencia y consumo

El resumen por tanda se guarda antes de pedir el plan siguiente. Incluye hasta cuatro decisiones y cuatro bloqueos de 120 caracteres junto a sus identificadores y ocho referencias de evidencias. El objetivo, las tareas y el veredicto permanecen en sus campos originales. El coordinador y team_status pueden consultar este estado. Los consumidores antiguos pueden ignorarlo.
