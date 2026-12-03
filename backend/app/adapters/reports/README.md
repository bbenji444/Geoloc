# adapters/reports/

El reporte de una carpeta de caso o de una consulta del historial ([ADR-0005](../../../../docs/adr/0005-reportes-de-casos.md)), en PDF o en un solo archivo HTML interactivo. Lo que va en el reporte lo decide `GenerateReports` (`app/application/use_cases/reports.py`); aquí solo se dibuja. Viene del reporte del monitor (su ADR-0018): misma portada, encabezado, pie y fuentes.

| Archivo | Qué hace |
| --- | --- |
| `automatic_report.py` | `GeneratedAutomaticReport`: el PDF que se adjunta al correo de cada corrida automática («Enviar reporte a»), con este mismo `GenerateReports`: el de la carpeta si la búsqueda es seguimiento de una, si no el de la consulta. |
| `render.py` | `ReportRenderer`: llena las plantillas y devuelve el PDF (WeasyPrint, solo lee `file:` y `data:`) o el HTML interactivo. |
| `view.py` | El color, la letra y la etiqueta de cada consulta («A3»), y el subtítulo. |
| `labels.py` | Textos y fechas en español: compañía, estado, distancia, velocidad, lapso, coordenadas y número con espacios. |
| `track_map.py` | El mapa del trayecto del PDF en SVG, dibujado en Python (sin PostGIS): cuadrícula en metros, escala, norte, radios, rutas y puntos. |
| `cover.py` | La red de nodos de la portada (como la del monitor, con nodos esmeralda). |
| `interactive.py` | Los datos del HTML en JSON escapado, MapLibre como script normal y las fuentes en `data:`. |
| `templates/report.css` | Del monitor, sin cambios: A4, portada, encabezado y pie con número de página. |
| `templates/case-report.css`, `case_report.html.j2` | Lo propio del PDF del caso: mapa, tabla de consultas, fichas del equipo y búsquedas automáticas. |
| `templates/interactive.*` | La página interactiva: mapa de seguimiento, reproductor, filtros, detalle, gráfica de velocidad, tabla y equipos. Todo el texto entra con `textContent`. |
| `vendor/` | MapLibre GL 6.14.0 (BSD-3) sin cambios, con su manifiesto. |
| `fonts/` | Del monitor, sin cambios: Noto Sans, Barlow y Orbitron (OFL) con su manifiesto. |

El HTML solo sale a internet por las calles del mapa (OpenFreeMap, sin llave); sin conexión queda el fondo oscuro con los puntos y la ruta.

Para ver cómo queda con datos de prueba: `tests/unit/test_report_render.py` genera un PDF y un HTML y revisa la Ñ, los acentos y el escape del JSON.
