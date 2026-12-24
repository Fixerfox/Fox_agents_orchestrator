# SPEC-138 · Prueba reproducible de una web de reservas

**R138.1** [M23] El comando explícito test:web inicia un proyecto temporal con Codex y supervisión. Ofrece cinco perfiles, separa diseño y cálculo, comprueba los traspasos al integrador y la revisión independiente. El agente de traducción debe quedar fuera.

**R138.2** [M23] Un verificador externo al equipo comprueba la interfaz, límites de plazas, descuento por cantidad, redondeo, filtro, reinicio y ancho móvil. Rechaza resultados incorrectos aunque el supervisor los apruebe.

**R138.3** [M23] Guardar en un directorio nuevo de salida la web y el informe con tiempos, tokens por función, caché, agentes, revisiones y fallos. Sin reintentos manuales. Las pruebas ordinarias usan dobles sin proveedor.

## Revisión
El ensayo real se activa expresamente. Los agentes no reciben el verificador ni las cifras esperadas. Las salidas parciales no acreditan éxito. La prueba no cambia el proyecto de trabajo habitual.

## Ejecución
Desde la raíz, ejecutar `npm run test:web` con una sesión Codex activa. Usa el motor real y consume tokens. Se permiten dos especialistas simultáneos, cuatro tandas y quince minutos de espera sin tope de tokens. Ante una petición de intervención se cancela la prueba. El proyecto temporal se elimina al salir.

Revisar `out/web/oficio-*/informe.json`, los cuatro archivos de la web y las capturas 1440.png y 390.png. El tiempo mide el encargo desde el envío hasta la consulta final del chat. No incluye compilación ni comprobación posterior en Chromium. Comparar solo ejecuciones con los mismos requisitos y verificar visualmente ambas capturas antes de valorar el diseño.
