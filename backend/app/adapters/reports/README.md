# adapters/reports/

El reporte de una carpeta de caso o de una consulta del historial ([ADR-0005](../../../../docs/adr/0005-reportes-de-casos.md)), en PDF o en un solo archivo HTML interactivo. Lo que va en el reporte lo decide `GenerateReports` (`app/application/use_cases/reports.py`); aquí solo se dibuja. Nació del reporte del monitor (su ADR-0018); desde el 02/12/2026 el PDF tiene diseño propio: hoja carta con banda azul marino, una hoja por número con su ubicación, antena, QR, mapas y equipo, y su «Histórico de ubicaciones».

| Archivo | Qué hace |
| --- | --- |
| `automatic_report.py` | `GeneratedAutomaticReport`: el PDF que se adjunta al correo de cada corrida automática («Enviar reporte a»), con este mismo `GenerateReports`: el de la carpeta si la búsqueda es seguimiento de una, si no el de la consulta. |
| `render.py` | `ReportRenderer`: llena las plantillas y devuelve el PDF (WeasyPrint, solo lee `file:` y `data:`) o el HTML interactivo. |
| `view.py` | El color, la letra y la etiqueta de cada consulta («A3»), y el subtítulo. |
| `labels.py` | Textos y fechas en español: compañía, estado, distancia, velocidad, lapso, coordenadas y número con espacios. |
| `sheet.py` | La hoja de cada número en el PDF: renglones de «Ubicación» y «Antena», el QR al enlace de Google Maps (con `segno`), sus dos mapas y la ficha del equipo. |
| `coincidences.py` | «Coincidencias entre números»: las antenas donde salieron dos o más números y la menor diferencia de tiempo entre ellos. |
| `track_map.py` | Los mapas claros del PDF en SVG, dibujados en Python (sin PostGIS) sobre las calles con un velo blanco: el trayecto de todos (`track_svg`), la última ubicación con su radio en rojo (`location_svg`), las otras ubicaciones de un número (`route_svg`) y el mapa de calor (`heat_svg`). Sin calles, un plano gris con cuadrícula. |
| `dwell.py` | «¿Dónde pasó más tiempo?»: el peso de cada consulta (tiempo hasta la siguiente, con tope y piso), los sitios y la fórmula del calor (`heat_weight`, `HEAT_RAMP`, intensidad y radio por zoom) que comparten el PDF, el HTML y «Casos» (ADR-0005, punto 9). |
| `cover.py` | La red de nodos de la portada del monitor. Desde el rediseño del 02/12/2026 el PDF ya no la usa (sigue aquí hasta que se apruebe borrarla). |
| `interactive.py` | Los datos del HTML en JSON escapado, MapLibre como script normal, su worker como script clásico (`classic_worker`) y las fuentes en `data:`. |
| `embedded_tiles.py` | Las calles del HTML: al armarlo baja las teselas de la zona (contexto y detalle alrededor de cada sitio, con tope de 200 teselas y 4 MB) y las mete en el JSON, para que el mapa se vea sin red y con doble clic. |
| `templates/report.css` | Del monitor, sin cambios: A4, portada, encabezado y pie. Desde el 02/12/2026 el PDF ya no lo usa. |
| `templates/case-report.css`, `case_report.html.j2` | Todo el PDF: hoja carta, banda azul marino con el número en cada hoja, pie con expediente y página, resumen del caso, hoja y «Histórico de ubicaciones» por número, mapa de calor, coincidencias, búsquedas automáticas y «Cómo leer este reporte». Roboto en el texto y Orbitron solo en títulos. |
| `templates/interactive.*` | La página interactiva con el estilo y los mandos del trayecto de «Casos»: chips por número, escena con HUD, cámara que sigue, línea de tiempo por número, modo «Mapa de calor», detalle, lugares, gráfica de velocidad, tabla y equipos. Todo el texto entra con `textContent`. |
| `vendor/` | MapLibre GL 6.14.0 (BSD-3) sin cambios, con su manifiesto. |
| `fonts/` | Del monitor, sin cambios: Noto Sans, Barlow y Orbitron (OFL) con su manifiesto. Más `roboto-400.woff2` y `roboto-500.woff2`, copiadas de `frontend/src/assets/fonts/` (las mismas de la interfaz). El PDF usa Roboto 400 y 500, Orbitron 700 y Noto Sans de respaldo; Barlow ya no. |

Fuentes Roboto del HTML y del PDF (no son del monitor; por eso no van en el manifiesto de `fonts/`):

| Archivo | SHA-256 | Licencia |
| --- | --- | --- |
| `roboto-400.woff2` | `425c0713a8176f92273d378599c7eac57de7fafabd4bd0ed457b70eb8f80d371` | VERIFICAR: la misma copia de la interfaz (OSINT Oráculo, 26/10/2026); Roboto se publica con Apache 2.0 u OFL según la versión. |
| `roboto-500.woff2` | `5bcc3aa180e7f26f643cd5b2621cd7c2de193d0661d913a94afd3d4881a7a34b` | VERIFICAR: igual que la anterior. |

El HTML no sale a internet al abrirse: las calles las baja la API al armarlo (`REPORT_TILES_URL`, como el PDF) y van dentro del archivo; una CSP en la página prohíbe cualquier conexión. Si la API no llegó al servicio de teselas, el reporte trae el fondo oscuro con los puntos, la ruta y el calor. Ojo: la política de OpenStreetMap no permite usar sus teselas sin conexión (riesgo abierto del ADR-0005, punto 7).

Para ver cómo queda con datos de prueba: `tests/unit/adapters/test_report_render.py` genera un PDF y un HTML y revisa la Ñ, los acentos, el escape del JSON, que el HTML no pida nada afuera y su tamaño con el tope de calles; `test_report_pdf_layout.py` revisa la estructura del PDF (hojas por número, histórico, número sin coordenadas, coincidencias, caso vacío) y `test_report_embedded_tiles.py` qué teselas entran en el HTML y cuándo se deja de pedir.
