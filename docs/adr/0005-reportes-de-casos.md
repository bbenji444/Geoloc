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
   - Si no hay internet, o el estilo no responde en unos segundos, el mapa usa un **fondo oscuro propio**, sin calles, con los mismos puntos, ruta, radios y calor.
8. **El HTML se ve y se maneja como el trayecto de «Casos»** (Benji, 02/12/2026: «se ve muy genérico… quita esos botones horribles»). Ya no hay botones «Oscuro», «Calor», «Radios», «3D» ni «Ampliar». `interactive.js` reescribe sin React `TrajectoryPlayer`, `TrajectoryHud`, `TrajectoryTimeline`, `TrajectoryMap` y `ui/trajectory.ts`:
   - chips por número (prenden y apagan el número en mapa, calor, tabla y gráfica);
   - Play/Pausa, parada anterior y siguiente, 1×/2×/4×/8×, y espacio y flechas del teclado;
   - «Cámara: seguir» (inclinada detrás del marcador) y «Vista general»; pantalla completa como ícono;
   - HUD con hora, lugar, recorrido y velocidad; marcador con núcleo, anillo, rumbo y onda; estela tipo cometa;
   - línea de tiempo con una marca por consulta y una pista por número;
   - los radios de cobertura siempre tenues;
   - pasar el mouse por un punto del mapa enciende su fila, su marca y su barra de velocidad, y al revés.
   - **Colores y letras del proyecto:** Orbitron y Roboto (las mismas del frontend), los tokens del HUD, `SOURCE_COLORS` con un número y `LANE_COLORS` con varios. **Sin dorado** (#e3c779 se quitó del HTML y del PDF; el acento del PDF es `--oraculo-a2`).
   - **Rendimiento** (Benji: «se traba mucho»): nada de `backdrop-filter` sobre el mapa; las animaciones sin fin solo en el marcador y en lo señalado; la estela y el HUD se refrescan a lo más cada 33 ms al reproducir (el marcador y la cámara sí van en cada cuadro); las capas se crean una vez y cambiar de modo solo cambia su visibilidad.
   - Con «Reducir movimiento» del sistema no hay animaciones y la reproducción salta de parada en parada.
9. **Mapa de calor: «¿Dónde pasó más tiempo?»** (Benji: «me interesa muchísimo»; segunda vuelta: «mide el calor equivalente al tiempo que estuvo ahí… desde algo tenue hasta algo más cálido… sin exagerar»). Va en el HTML (modo «Recorrido / Mapa de calor», capa `heatmap` de MapLibre) y en el PDF (figura sobre las mismas calles más la tabla de los 5 lugares). La fórmula vive en `backend/app/adapters/reports/dwell.py`, con pruebas, y **«Casos» del sistema debe copiar exactamente estos números**:
   - **Peso de una consulta:** horas hasta la siguiente consulta del mismo número (cualquiera, con o sin coordenadas), con **tope de 3 h** (`MAX_DWELL_HOURS`) y **piso de 5 min** (`MIN_DWELL_HOURS`; la última consulta lleva el piso). Una consulta sin coordenadas no pesa en ningún lugar.
   - **Sitio:** número + coordenadas redondeadas a 4 decimales. Las horas de las consultas del mismo sitio se suman.
   - **Normalización absoluta:** `peso = min(horas_del_sitio / 3, 1)` (`heat_weight`, `HEAT_FULL_HOURS = 3`). No se compara con el sitio de más tiempo: 45 min pintan igual en cualquier reporte.
   - **Rampa** (`HEAT_RAMP`; peso → color, opacidad), con los colores del proyecto:

     | Peso | Tiempo | Color | Opacidad |
     |---|---|---|---|
     | 0 | 0 | `#005f7f` | 0 |
     | 0.0833 | 15 min | `#005f7f` | 0.35 |
     | 0.1667 | 30 min | `#0090b8` | 0.55 |
     | 0.3333 | 1 h | `#00d2ff` | 0.70 |
     | 0.6667 | 2 h | `#ffb020` | 0.85 |
     | 1 | 3 h o más | `#ff3333` | 0.92 |

   - **Leyenda:** «Menos tiempo … Más tiempo» con marcas «15 min · 1 h · 2 h · 3 h o más».
   - **MapLibre:** `heatmap-weight = peso`; `heatmap-color` interpola la rampa sobre `heatmap-density`. El centro del núcleo gaussiano de MapLibre vale `peso × intensidad / √(2π)`, así que con **intensidad √(2π) ≈ 2.5066** la densidad en el centro de un sitio es su peso y el color cae en sus horas. Para no saturar cuando los sitios se enciman de lejos, la intensidad es `√(2π) ×` 0.5 en zoom 9, 0.75 en zoom 11 y 1 desde zoom 13. **Radio** (px): 18 en zoom 9, 34 en 11, 64 en 13, 120 en 15, 300 en 18 (interpolación lineal).
   - **PDF:** cada sitio es una mancha de 14 aros (WeasyPrint no pinta `radialGradient`) con el color y la opacidad de la rampa; su radio crece con la raíz del peso.
   - El JSON del HTML trae todos estos números (`heat.ramp`, `heat.intensity`, `heat.radius`, `heat.legend`, `heat.fullHours`): el script no inventa ninguno.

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
