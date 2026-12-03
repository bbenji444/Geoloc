# ADR-0005: Reportes de casos y consultas en PDF y HTML interactivo

- **Estado:** aceptado (02/12/2026, Benji).
- **Fase:** F7.

## Contexto

Benji (02/12/2026) pidió:

> «necesito que me hagas una opción para que me genere un reporte en cuanto a la parte de los casos que me pueda dar tanto un PDF como un HTML dinámico. Necesito que se vea súper bien y básate en el PDF y el HTML de el monitor de noticias. Por favor, se tiene que hacer para cualquier carpeta o búsqueda individual que yo solicite. El HTML sí tiene que ser dinámico, con un mapa igual de seguimiento y pues que vengan funciones muy padres, por favor.»

Hasta ahora la especificación dejaba fuera los reportes («Reportes PDF o exportación», sección 4) y excluía Jinja2 y WeasyPrint del stack (sección 5.4).

El monitor de noticias ya genera su reporte así (su ADR-0018):

- una plantilla Jinja2 (`report.html.j2` + `report.css`) arma el HTML;
- WeasyPrint lo convierte a PDF A4, con las fuentes Noto Sans, Barlow y Orbitron incluidas en el repositorio;
- el mapa del PDF es un SVG fijo que sale de PostGIS (`ST_AsSVG`);
- su «HTML» en pantalla es el mismo documento con un script de índice, pliegues y filtro. **No tiene un mapa interactivo.**

El localizador no tiene PostGIS, y sus teselas (PMTiles autoalojados detrás de nginx) no caben en un archivo suelto que se descarga.

Se le presentaron tres opciones a Benji:

1. Copiar tal cual (Jinja2 + WeasyPrint + pypdf para pruebas, y Pango en el sistema).
2. Sin librerías nuevas: HTML con Python puro y PDF con «Imprimir → Guardar como PDF» desde el navegador.
3. Todo en el frontend, también con el PDF impreso desde el navegador.

Para el mapa del HTML, tres caminos: sin calles (fondo vectorial ligero), con calles de un servicio externo, o meter teselas en el archivo (no cabe).

## Decisión

Benji eligió el 02/12/2026, en el chat:

- **«Igual al monitor»:** se instalan `jinja2`, `weasyprint` y `pypdf` (solo pruebas) en `backend/pyproject.toml`, con su `uv.lock`, y Pango (`libpango-1.0-0`, `libpangoft2-1.0-0`, HarfBuzz) en WSL. `make bootstrap` lo instala y la VM (F5) lo necesitará igual.
- **«Con calles de internet»:** el HTML descargable usa MapLibre con un estilo público y gratuito que no pide llave.

Cómo queda:

1. **Una opción «Generar reporte»** en cada carpeta de caso (también las ajenas que ve el superusuario, que son de solo lectura) y en cada consulta del historial o de la ficha. Se elige **PDF** o **HTML interactivo**. En una carpeta se puede pedir además «todo el historial» de cada número.
2. **API:** `POST /api/v1/reports/case` (`{caseId, format, includeAll}`) y `POST /api/v1/reports/lookup` (`{lookupId, format}`). Responden el archivo con `Content-Disposition: attachment` y `Cache-Control: no-store`. Los números nunca van en la URL ni en el nombre del archivo.
3. **Permisos:** los datos se leen con el mismo contexto de la persona que el resto de la API (seguridad por filas):
   - una carpeta: la propia, o cualquiera si es superusuario;
   - una consulta: solo las propias, igual que el historial.
4. **Bitácora:** cada reporte generado deja `report.case_generated` o `report.lookup_generated` en `audit_log`, con usuario, IP, carpeta o consulta, formato y cuántos números y consultas lleva. El número no va completo en la bitácora. En «Accesos» sale en el grupo «Reportes».
5. **PDF (WeasyPrint):**
   - el **mismo `report.css` del monitor sin cambios**: portada Oráculo oscura con red de nodos, número de expediente, encabezado y pie en cada hoja («USO INTERNO · CONFIDENCIAL», «Página X de Y»), y las mismas fuentes;
   - encima, `case-report.css` con lo propio del caso: tabla de consultas, ficha del equipo y mapa;
   - el **mapa fijo** es un SVG armado en Python con los puntos numerados, la ruta, los radios de cobertura, una cuadrícula con escala y el norte. No usa PostGIS. Debajo lleva **calles** (Benji, 02/12/2026: «no se les ve el mapa»): la API baja las teselas raster estándar de OpenStreetMap (`REPORT_TILES_URL`, sin llave; las de CARTO ya piden llave) en paralelo, con espera de 4 s por tesela y memoria, y las pone como `data:` en el SVG con el crédito «© OpenStreetMap». Sin internet, sale el plano sin calles;
   - WeasyPrint solo lee archivos locales y `data:` (la foto del equipo). Nunca pide nada a internet.
6. **HTML interactivo:** un solo archivo autocontenido:
   - MapLibre GL 6.14.0 (la misma versión del frontend) va **dentro** del archivo, copiado en `backend/app/adapters/reports/vendor/` con su licencia y huella;
   - las fuentes van en `data:`;
   - los datos van en un bloque JSON escapado;
   - trae reproducción con Play, velocidades, línea de tiempo, filtros, tarjetas, ficha del equipo y totales que se recalculan.
7. **El HTML se abre como página** (Benji, 02/12/2026: «me refería a la página dinámica»): el botón abre una pestaña nueva y le muestra el reporte (un `blob:` del mismo origen); si el navegador bloquea la pestaña, se descarga. Abierto como archivo (`file://`), el navegador no siempre carga las calles. *Pendiente de la F5:* detrás de nginx, la pestaña hereda la CSP de la página (sin scripts en línea ni conexiones externas); habrá que servir la vista del reporte con su propia CSP.
7. **Mapa base del HTML:** el estilo `dark` de **OpenFreeMap** (`https://tiles.openfreemap.org/styles/dark`). Es libre, no pide llave ni registro y sus datos son de OpenStreetMap. Lleva su atribución: «OpenFreeMap © OpenMapTiles · Datos de © OpenStreetMap».
   - Si no hay internet, o el estilo no responde en unos segundos, el mapa usa un **fondo oscuro propio**, sin calles, con los mismos puntos, ruta y radios.
   - Hay un botón para cambiar entre «Calles» y «Oscuro».

### Excepción a «sin servidores de mapas externos»

La sección 5.4 dice: «sin servidores de mapas externos». **Benji aceptó una excepción solo para el archivo HTML descargado:**

- quien lo abre con internet pide teselas a OpenFreeMap. OpenFreeMap ve su IP y la zona del mapa que mira, pero nunca el número ni los datos del reporte;
- la aplicación sigue sin pedir nada a servidores de mapas externos;
- el PDF tampoco pide nada.

## Alternativas consideradas

- **Opción 2: HTML con Python puro y PDF impreso desde el navegador.**
  - A favor: sin librerías ni paquetes del sistema nuevos.
  - En contra: el PDF no se genera solo, depende de cada navegador (márgenes, encabezados, saltos de página) y no se puede probar automáticamente. Tampoco quedaría igual al del monitor.
- **Opción 3: todo en el frontend.**
  - A favor: no toca el backend.
  - En contra: tiene los mismos problemas del PDF que la opción 2. Además, la bitácora dependería de que la pantalla avise, y no se podría confiar en ella.
- **Mapa del HTML sin calles** (fondo vectorial ligero): funciona sin internet, pero Benji prefirió ver calles. Queda como respaldo automático.
- **Meter teselas en el archivo:** una sola zona de una ciudad pesa decenas de MB. Además habría que recortar el PMTiles por reporte.
- **Raster de `tile.openstreetmap.org`:** su política de uso desaconseja este tipo de uso desde aplicaciones, y su estilo claro no va con la estética HUD.

## Consecuencias

- Tres dependencias más en Python (`jinja2`, `weasyprint`, `pypdf` en pruebas) y Pango en WSL y en la VM (F5).
- Las piezas copiadas del monitor (`report.css` y las fuentes) se comparan con `make verificar-copia`, como las demás (ADR-0001).
- El HTML pesa alrededor de 1.9 MB (medido el 02/12/2026 con la carpeta de ejemplo): MapLibre y su worker son 1.6 MB; el resto, las fuentes y los datos. Para subir de versión hay que reemplazar `vendor/` y su huella junto con el `package.json` del frontend.
- Generar un PDF tarda alrededor de un segundo. Corre en un hilo aparte para no frenar la API.
- El reporte es una foto del momento: no se guarda en el servidor. Cada descarga se vuelve a armar y queda en la bitácora.
