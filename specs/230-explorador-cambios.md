# SPEC-230 · Explorar los archivos y localizar sus cambios

**Estado** Implementada · **Hito** M25 · **Prioridad** P2

## Problema y recorrido

En ejecuciones con varios especialistas, una lista plana obliga a leer cada ruta y a recorrer líneas sin cambios para reconstruir el resultado. Una persona busca los archivos de un agente, revisa varias modificaciones de un archivo y abre el paso que lo produjo.

## Requisitos

**R230.1** [M25] Permitir en Archivos y en el visor elegir entre la lista completa, la agrupación por carpeta y la agrupación por agente. Conservar el archivo seleccionado, las operaciones existentes y la cuenta de archivos únicos. Admitir archivos en la raíz y copias antiguas sin autor registrado.

**R230.2** [M25] Respetar todos los pasos que tocaron el archivo, incluidos los de subdiagramas. No atribuir una autoría segura a cambios inciertos ni deducir agentes al faltar evidencia. Ofrecer un salto por paso con su ruta completa al detalle de la ejecución, sin restaurar archivos ni lanzar trabajo.

**R230.3** [M25] En texto con copia, plegar tramos largos sin cambios, manteniendo contexto y numeración original. Permitir desplegar un tramo o ver la diferencia completa, con sus totales intactos. Conservar las vistas de contenido, Markdown, fichero ausente, binario, truncado y sin copia.

**R230.4** [M25] Recorrer con botones accesibles el siguiente y el anterior bloque de cambios, mostrar su posición y señalarlo en la vista. Reiniciar el recorrido al cambiar de archivo. No ofrecer saltos inexistentes ni agrupar cambios como si fueran versiones independientes de cada agente.

## Criterios de revisión

Usar al menos 20 archivos, un archivo compartido, un paso anidado y evidencia incierta. Revisar cambios al inicio y al final, tramos internos, archivos iguales y una lectura fallida. Mantener la lectura mediante la API de proyecto y los límites del visor.

## Implementación y límites

[runFiles](../packages/editor/src/run-audit.ts) asocia los cambios a los pasos y peticiones observados. El archivo compartido aparece en cada grupo aplicable y se cuenta una sola vez en el total. La vista de diferencias compara el contenido actual y la copia de antes de la ejecución. Las líneas de cada cambio no incluyen información de autoría. En textos grandes se recortan los extremos comunes antes de calcular la diferencia. Si el tramo restante supera el límite de la comparación por líneas, se presenta como sustitución en bloque.

[Pruebas del explorador](../packages/ui/test/file-explorer.test.tsx) y comprobación con datos simulados en Electron, con 20 archivos, navegación entre dos bloques y selección de un paso anidado.
