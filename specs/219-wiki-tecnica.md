# SPEC-219 · Wiki de uso e ingeniería

Amplía SPEC-205 sin cambiar el motor. La guía se distribuye como un único HTML que se abre sin conexión. El lector puede pasar de una tarea en pantalla a los datos que la respaldan.

**R219.1** [M23] Mantener rutas históricas, navegación por capítulos, búsqueda sin tildes, enlaces internos, acceso por teclado y vista estrecha. Ofrecer accesos de uso e ingeniería, un índice de las especificaciones con su estado de implementación total o parcial y una sección de las cuatro mejoras de experiencia con sus requisitos desplegables y enlaces directos. Reflejar su estado del hito M24 y mantener fuera del catálogo los borradores. Conservar lectura sin dependencias externas, incluyendo los esquemas.

**R219.2** [M23] Explicar con esquemas el trayecto de una orden, las fronteras entre capas, eventos, contratos, gestión del conocimiento, almacenamiento, límites del motor, seguridad y diagnóstico. Incluir ejemplos JSON válidos y rutas de código comprobables. Distinguir resultados declarados, comprobaciones del motor y juicios de calidad.

**R219.3** [M23] Permitir recorrer de forma interactiva el caso distribuido y consultar las nueve mediciones de SPEC-217 por variante. Separar caché, entrada nueva y salida, mantener las unidades y señalar las limitaciones. Mostrar los ejemplos de cálculo local aparte y conservar las evaluaciones históricas con su alcance.

**R219.4** [M23] Regenerar el catálogo, los requisitos de UX y las cifras desde las fuentes versionadas sin llamar al proveedor. Comprobar que la wiki coincide con las fuentes, que cada destino existe, que las muestras son válidas y que la vista de impresión muestra los capítulos. Enlazar la guía desde el README.

## Pruebas

Vitest para el HTML y sus interacciones, comprobación local en Chromium para tamaños de escritorio y móvil. Comprobar enlaces, cambio de capítulo, búsqueda, consulta de fichas, recorrido del ejemplo y resultados.
