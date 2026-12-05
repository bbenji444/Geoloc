# ADR-0005: Reportes de casos y consultas en PDF y HTML interactivo

- **Estado:** aceptado (02/12/2026, Benji). Cambios del 04/12/2026: periodo, radio de coincidencia, calor por número de geos y colores mate (puntos 1, 2, 4, 5, 8 y 9).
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
- **«Con calles de internet»:** el HTML descargable usa MapLibre con un estilo público y gratuito que no pide llave. *Desde el 02/12/2026* las calles van dentro del archivo, y *desde el 03/12/2026* salen del mapa base propio del sistema, con una capa en vivo encima cuando hay red (punto 7, «Mapa base del HTML: mixto»).

Cómo queda:

1. **Una opción «Generar reporte»** en cada carpeta de caso (también las ajenas que ve el superusuario, que son de solo lectura) y en cada consulta del historial o de la ficha. Se elige **PDF** o **HTML interactivo**. En una carpeta se elige además el **periodo** (el mismo del trayecto: de tal día a tal día; sin él, todo el historial) y el **radio de coincidencia** (Benji, 04/12/2026; hasta entonces se podía pedir «todo el historial» de cada número).
2. **API:** `POST /api/v1/reports/case` (`{caseId, format, fromDate, toDate, coincidenceM, colors}`: días de la Ciudad de México, los dos inclusive, el radio de 100 a 5000 m, 500 si no se manda, y el color `#rrggbb` de cada número que se cambió en la pantalla, para que el reporte lo pinte igual; un periodo al revés, un radio fuera de rango o un color mal escrito es un 422 con su campo) y `POST /api/v1/reports/lookup` (`{lookupId, format}`). Responden el archivo con `Content-Disposition: attachment` y `Cache-Control: no-store`. Los números nunca van en la URL ni en el nombre del archivo.
3. **Permisos:** los datos se leen con el mismo contexto de la persona que el resto de la API (seguridad por filas):
   - una carpeta: la propia, o cualquiera si es superusuario;
   - una consulta: solo las propias, igual que el historial.
4. **Bitácora:** cada reporte generado deja `report.case_generated` o `report.lookup_generated` en `audit_log`, con usuario, IP, carpeta o consulta, formato, cuántos números y consultas lleva, el periodo (`desde`, `hasta`) y el radio (`radio_m`). El número no va completo en la bitácora. En «Accesos» sale en el grupo «Reportes».
5. **PDF (WeasyPrint).** Rediseño del 02/12/2026 (Benji: «El PDF es un punto importante… Homológalo y hazlo parecido»), tomando como guía visual un reporte de localización que mandó; de ese ejemplo se toma el **formato**, no sus datos ni sus rótulos:
   - **Textos del sistema** (Benji, 03/12/2026: «corrígelo para que vaya acorde a los textos que estamos ocupando»): los rótulos son los mismos de la pantalla para el mismo concepto (`frontend/src/ui/texts.ts`: la ficha de un resultado, el historial y «Casos») y del HTML: «Número», «Ubicación de la antena», «Coordenadas», «Radio», «Red», «MCC-MNC», «LAC», «Cell ID», «Resultado», «Dispositivo», «Modelo», «IMEI», «Fecha y hora», «Consultas», «Trayecto del número», «Con ubicación», «Abrir en Google Maps». Los rótulos de la hoja viven en `sheet.py` y son solo del PDF; `labels.py` (compartido con el HTML) no cambió. `test_report_pdf_layout.py` revisa que no vuelvan los rótulos del ejemplo.
   - **Hoja carta, sin portada.** Cada hoja lleva arriba una **banda azul marino** de lado a lado con el número como lo escribe la pantalla («Número 55 5000 6666») o el título de la carpeta, con el **logo de Oráculo** a la izquierda (el mismo vector de la interfaz, `logos/oraculo-icon.svg`, desde el 03/12/2026) y la marca «ORÁCULO · LOCALIZADOR» a la derecha; abajo, el expediente, «Uso interno · Confidencial» y «Página X de Y». Ya no usa el `report.css` del monitor ni la red de nodos de la portada (`cover.py`).
   - **Letras del sistema:** desde el 03/12/2026 todo el texto del PDF va en Orbitron, como en la pantalla (Benji: «el texto del reporte está muy de Arial, muy de Word… a TODO el texto en general, no solo a los títulos»): Orbitron 400 en el texto corrido, valores, tablas, fechas y notas (7 pt con interlineado de 1.45 a 1.6 para que se lea en carta) y Orbitron 700 en títulos, rótulos, teléfonos y lo «negrito». Noto Sans queda de respaldo solo para las letras que Orbitron no trae (·, «, », ©). Desde el mismo día las etiquetas de los mapas también van en Orbitron (Benji: «ponle también Orbitron a las etiquetas de los mapas»): 400 en nombres de calles y colonias, escala, crédito y leyenda del calor; 700 en las marcas A1/B1, los lugares del calor y la «N». Como Orbitron es ~30 % más ancha que Roboto, los nombres ya no se miden con un promedio por letra sino con el avance real de cada letra, leído de los mismos WOFF2 con fontTools (llega con WeasyPrint; `map_text.py`), y no se escriben donde van la escala, el norte, el crédito o la leyenda. El PDF ya no incrusta Roboto. El logo de Oráculo va en la banda junto a «ORÁCULO · LOCALIZADOR», a la derecha; la izquierda lleva solo el título. Ya no usa Barlow. Identidad del sistema, sobria y formal (Benji, 03/12/2026: «dale un poquito más de diseño acorde a lo de nosotros sin perder el formato del ejemplo»): azul marino y gris, con el cian de Oráculo como acento discreto (oscurecido a `#0090bb` en papel: barras finas en los títulos de sección, la fila más reciente y el título del mapa grande; nada de neón ni de los lilas y mentas del ejemplo); rótulos chicos en mayúsculas espaciadas; esquinas rectas (las marcas A1/B1, en la tabla y en los mapas, son rectángulos con esquinas mínimas); tablas con líneas horizontales y zebra tenue; la palomita verde o el tache rojo. Los logos de las compañías conservan su pastilla.
   - **Resumen** (solo en una carpeta): expediente, el periodo pedido («Del 01/12/2026 al 04/12/2026», «Desde el …», «Hasta el …» o «Todo el historial»; Benji, 04/12/2026), el radio de coincidencia, recorrido, compañías y quién lo generó; la descripción; la tabla «Números del caso» con ✓/✗, y el mapa del trayecto de todos los números.
   - **Una hoja por número** (`sheet.py`). A la izquierda, renglones de etiqueta y valor: la compañía con ✓ si su última consulta trajo ubicación; número, primera y última consulta; «Ubicación de la antena» (fecha y hora, coordenadas y radio); un **QR** que abre esas coordenadas en Google Maps, con la liga «Abrir en Google Maps» debajo; «Red» (MCC-MNC, LAC, Cell ID y resultado) y «Dispositivo» (modelo según la compañía, si lo manda, e IMEI), los mismos grupos de la ficha de la pantalla. A la derecha, el mapa de la última ubicación («Con ubicación · fecha») con el radio en rojo translúcido y el pin, y «Trayecto del número». Abajo, la foto y la ficha del equipo (ADR-0004). Un número sin coordenadas dice «Sin coordenadas» en rojo, sin punto, sin mapa y sin QR.
   - **«Consultas»** de cada número (como la tabla del HTML): ✓/✗ de ubicación, N.º, fecha y hora (Ciudad de México), compañía, coordenadas con LAC, Cell ID y MCC-MNC, radio y tramo. La más reciente va primero, resaltada con el fondo claro del acento y su raya cian.
   - **Cierre:** el mapa de calor con sus 5 lugares (punto 9); **«Coincidencias»** (03/12/2026: dos números a menos del radio de coincidencia —500 m de fábrica; desde el 04/12/2026 se elige al pedir el reporte, de 100 a 5000 m, y la regla escrita lo dice— y con menos de 30 min entre sus consultas, la misma regla del trayecto de «Casos»; la detección es pura en `app/domain/coincidences.py`, el PDF la pone en tabla y el HTML en un panel cuyo renglón lleva la reproducción y el mapa a ese momento; si no hay, «Sin coincidencias»); **«Antenas compartidas»** (`coincidences.py`: las antenas donde salieron dos o más números y la menor diferencia de tiempo entre ellos; reemplaza las «relaciones con terceros» del ejemplo, que salen de datos que el localizador no tiene); las búsquedas automáticas, y «Cómo leer este reporte».
   - **Mapas claros**, en SVG armado en Python (`track_map.py`, sin PostGIS): calles con un velo blanco, la ruta en azul marino con el color de cada número, radios de cobertura, escala, norte y crédito. Las **calles** (Benji, 02/12/2026: «no se les ve el mapa»): desde el 03/12/2026 salen del mapa base propio (punto 7), no de internet. `street_svg.py` lee las teselas vectoriales de la zona y las dibuja como trazos SVG con los colores de la variante clara del globo: agua, parques, hospitales, escuelas y zonas industriales como rellenos; calles por jerarquía con su borde; nombres de colonias y de calles en Orbitron 400 con halo blanco, girados sobre la calle, medidos con el ancho real de sus letras y sin encimarse entre sí ni con la escala, el norte, el crédito o la leyenda. Los edificios no van: bajo el velo casi no se ven y eran la mitad del SVG. El crédito dice «© colaboradores de OpenStreetMap · Protomaps». Sin el mapa base (`REPORT_BASEMAP_DIR` no existe) sale un plano gris con cuadrícula, con los mismos puntos. Hasta el 03/12/2026 la API bajaba teselas raster de `tile.openstreetmap.org` (`REPORT_TILES_URL`, ya no existe), lo que su política no permite.
   - **Logos de las compañías** (Benji, 03/12/2026): donde el PDF nombra la compañía de un número (resumen, «Números del caso», la hoja y sus «Consultas») va el logo de Telcel o Altán en la pastilla de la interfaz, como vector (`carrier_logos.py`, copia de `frontend/src/assets/operators/`). El nombre queda como texto transparente encima, para buscarlo y copiarlo. El HTML los usa igual (punto 6).
   - El QR lo dibuja `segno`, que ya era dependencia (el 2FA, `adapters/security/qr.py`): no se instaló nada nuevo.
   - **Lo que el ejemplo trae y este reporte no:** dirección (no hay geocodificación inversa), IMSI y Short Cell Id (las compañías no los entregan) y relaciones con terceros.
   - El PDF que se adjunta a las búsquedas automáticas (`automatic_report.py`) sale de este mismo `GenerateReports` y esta misma plantilla.
   - WeasyPrint solo lee archivos locales y `data:` (la foto del equipo); las calles le llegan ya dibujadas en el SVG. Nunca pide nada a internet.
6. **HTML interactivo:** un solo archivo autocontenido:
   - MapLibre GL 6.14.0 (la misma versión del frontend) va **dentro** del archivo, copiado en `backend/app/adapters/reports/vendor/` con su licencia y huella;
   - las fuentes van en `data:`;
   - los logos de Telcel y Altán van en `data:` dentro del JSON (tabla, detalle y chip de la parada); la CSP ya permitía `img-src data:`;
   - el encabezado lleva el logo de Oráculo core (el mismo del sistema) en lugar del punto con anillo, y los chips, las etiquetas A1/B1, el estado, las marcas del mapa, los lugares y los botones de ícono son rectangulares, con esquinas de 2 px (Benji, 03/12/2026: «que se vea menos con IA»); lo redondo queda para lo que es un punto (marcador, Play);
   - los datos van en un bloque JSON escapado;
   - trae reproducción con Play, velocidades, línea de tiempo, filtros, tarjetas, ficha del equipo y totales que se recalculan.
7. **El HTML se abre como página** (Benji, 02/12/2026: «me refería a la página dinámica»): el botón abre una pestaña nueva y le muestra el reporte (un `blob:` del mismo origen); si el navegador bloquea la pestaña, se descarga. Abierto como archivo (`file://`) se ve igual que en la pestaña (punto siguiente). *Pendiente de la F5:* detrás de nginx, la pestaña `blob:` hereda la CSP de la página de la app (`style-src 'self'`, sin scripts en línea): el reporte sale con Times New Roman y sin mapa (comprobado en Chrome 158 imitando esa CSP). El HTML no lo puede arreglar desde adentro, porque una CSP heredada solo se puede endurecer. Habrá que abrirlo en una página con su propia CSP (por ejemplo, una vista que sirva nginx con `sandbox allow-scripts` y a la que la app le pase el archivo) o descargarlo.
7. **Mapa base del HTML: mixto** (Benji, 02/12/2026: «no me está cargando el mapa… asegúrate de que me esté cargando bien»; 03/12/2026: «¿Con el mapa base ya se podría ver bien sin internet? Si sí, con ese se puede poner mixto: la opción con Internet y sin Internet, pues estaría mejor»). Del 02 al 03/12/2026 la API bajaba teselas raster de `tile.openstreetmap.org` y las metía en el archivo, lo que la política de OpenStreetMap no permite (<https://operations.osmfoundation.org/policies/tiles/>: ni uso sin conexión ni bajar teselas que nadie mira). Esa bajada se quitó: ni el PDF ni el HTML bajan nada al armarse.
   - **El mapa base propio** es el mismo del globo: `basemap_mexico.pmtiles` en `REPORT_BASEMAP_DIR` (por omisión `geodata/output`, lo llena `make geo-copiar`), con sus letras y sus íconos en `basemap-assets/`. Medido el 03/12/2026 y comparado con la librería `pmtiles` 4.5.0 de JavaScript (mismos bytes):
     - teselas vectoriales de Protomaps (datos de OpenStreetMap, ODbL), zooms 0 a 14, de México (longitud −118.6 a −86.5, latitud 14.3 a 32.9), 1.32 GB, 765 427 teselas distintas;
     - capas `earth`, `water`, `landuse`, `landcover` (hasta el zoom 7), `roads` (desde el 3), `pois` (desde el 5), `buildings` (desde el 11), `places` y `boundaries`;
     - en el zoom 14 van todas las calles con su nombre. La tesela del Zócalo (14/3680/7290) trae 369 tramos de calle, 264 con nombre, y 16 colonias y lugares. MapLibre amplía el zoom 14 hasta el zoom de calle sin perder nitidez, porque es vectorial.
   - **Cómo se lee sin librerías nuevas:** `pmtiles_file.py` (lector mínimo de PMTiles v3), `vector_tile.py` (lector mínimo de Mapbox Vector Tile 2.1) y `basemap.py` (teselas, letras, íconos y estilo, con memoria). El estilo es el del globo ya resuelto en `templates/basemap-style.json`. Lo genera `scripts/dev/estilo_mapa_reporte.mjs` desde `@protomaps/basemaps` 5.7.2, la misma versión del frontend, en sus variantes oscura (HTML) y clara (PDF), con nombres en español.
   - **Sin internet (lo que viaja en el archivo):** `embedded_tiles.py` recorta las teselas de la zona y las mete en el JSON tal como vienen (gzip, en base64). Primero va la zona con margen, desde 5 zooms antes del encuadre. Luego el detalle alrededor de cada sitio hasta el zoom 14, de lo más cercano a lo más lejano. Los topes son `MAX_EMBEDDED_TILES` = 300 y `MAX_EMBEDDED_BYTES` = 3.3 MB de gzip.
     - Las letras: solo los bloques de glifos que piden los nombres de esas teselas; el 0-255 va siempre.
     - Los íconos: los del mapa oscuro.
     - La página los da a MapLibre con protocolos propios (`reporte://`, `reporte-letras://`, `reporte-iconos://`) y dibuja las capas del globo de noche.
     - Donde una tesela no cupo, MapLibre amplía la de un zoom menor: menos detalle, nunca vacío.
     - Fuera del recorte queda el fondo oscuro de la escena.
   - **Con internet (capa en vivo):** debajo de lo embebido va una capa vectorial de **OpenFreeMap** (`REPORT_LIVE_TILES_URL`, por omisión `https://tiles.openfreemap.org/planet`, esquema OpenMapTiles, zooms 0 a 14), dibujada con los mismos colores oscuros. Su valor es lo que queda **fuera** del recorte (otra zona, otra ciudad, fuera de México); dentro, lo embebido ya trae el mismo detalle.
     - Política, leída el 03/12/2026 en <https://openfreemap.org/quick_start/>: sin llave ni registro, sin límite de vistas, uso comercial permitido; pide dar crédito a OpenFreeMap, OpenMapTiles y OpenStreetMap, y va en el mapa («© OpenFreeMap · © OpenMapTiles · © colaboradores de OpenStreetMap»).
     - Responde con CORS `*` y sin pedir `Referer`. Comprobado el 03/12/2026 en Chrome desde `file://` y desde la pestaña `blob:`.
     - La CSP de la página solo abre ese origen (`connect-src data: https://tiles.openfreemap.org`). Si la variable va vacía, el HTML sale solo con lo embebido y con `connect-src data:`.
   - **Si la red falla:** con `navigator.onLine` en falso la capa en vivo ni se pide. Si se pide y falla, se queda lo embebido, sin mensajes en la página ni errores del script. Chrome sí anota en su consola la petición que falló («Failed to load resource»); la página no puede evitarlo.
   - **Sin mapa base en el servidor** (la carpeta no existe): la API arranca igual y anota `report.basemap_unavailable`. El HTML sale con la capa en vivo, si hay red, o con un **fondo oscuro propio**, sin calles, con los mismos puntos, ruta, radios y calor.
   - **El worker de MapLibre** va como script clásico en una URL `data:` que acaba en `.cjs` (`interactive.js`, `WORKER_SUFFIX`). Desde `file://`, Chrome 158 no arranca un worker módulo desde `blob:null`, y sin worker MapLibre no dibuja nada salvo los marcadores HTML (ni calles, ni ruta, ni calor). Era la causa principal de que el mapa no cargara en el archivo descargado.
   - **Por qué no OpenStreetMap en vivo:** `tile.openstreetmap.org` responde con la imagen «Access blocked» a un navegador sin `Referer` (`file://`, o la página con `no-referrer`), comprobado el 02/12/2026.
8. **El HTML se ve y se maneja como el trayecto de «Casos»** (Benji, 02/12/2026: «se ve muy genérico… quita esos botones horribles»). Ya no hay botones «Oscuro», «Calor», «Radios», «3D» ni «Ampliar». `interactive.js` reescribe sin React `TrajectoryPlayer`, `TrajectoryHud`, `TrajectoryTimeline`, `TrajectoryMap` y `ui/trajectory.ts`:
   - chips por número (prenden y apagan el número en mapa, calor, tabla y gráfica);
   - Play/Pausa, parada anterior y siguiente, 1×/2×/4×/8×, y espacio y flechas del teclado;
   - «Cámara: seguir» (inclinada detrás del marcador) y «Vista general»; pantalla completa como ícono;
   - **panel de datos** vertical y angosto, arriba a la izquierda del mapa, como el de «Casos» (`TrajectoryHud`; Benji, 05/12/2026: «de manera vertical pegada al lado izquierdo del mapa… lo más primordial»). De arriba abajo: la cuenta del color del número (mate y con relieve, `.color-3d`), el número y su etiqueta; «Parada N de M» con el logo de la compañía y «Automática» o «Sin coordenadas»; la hora y la fecha; el lugar (coordenadas de la última antena) con su radio; lo recorrido y el total en un renglón chico. **Sin velocidad** (queda en «Velocidad por tramo», la tabla, la ficha y la cifra «Velocidad media»). Toda la cabeza pliega el panel (la elección dura mientras la página esté abierta); con varios números es el del que sigue la cámara; en el calor se esconde y queda la leyenda; no se imprime. Mide 188 px; 152 en un trayecto angosto (≤ 639 px) y 212 en uno ancho (≥ 1100 px). La cámara (vista general, seguir e ir a una parada o zona) encuadra en lo que el panel, las cámaras, en el calor la leyenda y, sin calles, el aviso de la esquina no tapan: se miden al cambiar de tamaño (si la cámara va en camino, se vuelve a encuadrar al llegar), el panel cuenta a la izquierda desplegado en un mapa ancho y arriba plegado o en el celular (`coverInsets` y `panelCover`, como `TrajectoryMap`); la leyenda y el aviso cuentan completos, sin el tope de 30 % de «Casos», porque la leyenda del reporte lleva su nota y en el celular mide más. Antes eran la tira de la parada arriba y la del HUD abajo, con la velocidad; abajo ya no se reserva nada para la escala, el zoom ni los avisos;
   - marcador con núcleo, anillo, rumbo y onda; estela tipo cometa;
   - línea de tiempo con una marca por consulta y una pista por número;
   - los radios de cobertura siempre tenues;
   - pasar el mouse por un punto del mapa enciende su fila, su marca y su barra de velocidad, y al revés.
   - **Colores y letras del proyecto:** Orbitron y Roboto (las mismas del frontend), los tokens del HUD, `SOURCE_COLORS` con un número y `LANE_COLORS` con varios. Desde el 04/12/2026, **mate** (Benji, por su jefe: «que no sean tan IA o tan brillosos… un poquito más mate»): carriles `#4a90b8`, `#b0607e`, `#8f9e45`, `#8170b8`, `#c06a52`, `#c4a443`, `#5a74b0`, `#4f9a7c` y `#c57f3e` (`view.PALETTE`, los mismos de «Casos»). Desde el 05/12/2026, cada número lleva el de su orden de alta en la carpeta, igual que en «Casos» (`view.lane_color` y `laneColor`): el primero que entró, `#4a90b8`; así, agregar un número no les cambia el color a los demás. Con un solo número, la ruta en `#4a90b8` y las paradas por compañía (Telcel `#4a90b8`, Altán `#c4a443`). La ruta ya no lleva halo ni núcleo blanco, y los marcadores y pines tienen un relieve discreto (luz arriba, sombra corta) en lugar de halos de color. **Sin dorado** (#e3c779 se quitó del HTML y del PDF; el acento del PDF es `--oraculo-a2`).
   - **Rendimiento** (Benji: «se traba mucho»): nada de `backdrop-filter` sobre el mapa; las animaciones sin fin solo en el marcador y en lo señalado; la estela y el panel de datos se refrescan a lo más cada 33 ms al reproducir (el marcador y la cámara sí van en cada cuadro); las capas se crean una vez y cambiar de modo solo cambia su visibilidad.
   - Con «Reducir movimiento» del sistema no hay animaciones y la reproducción salta de parada en parada.
   - **Formal, sin neón** (Benji, 03/12/2026: «que no se vea tan neón ni cosas tan estrepitosas… darle más formalidad, como al resto del sistema»): sin brillos ni sombras de neón, cian solo en rótulos y bordes tenues, Orbitron solo en cifras y rótulos cortos (título y texto en Roboto). Lo que flotaba en chips sobre el mapa y la tira del HUD de abajo son, desde el 05/12/2026, el panel de datos de arriba a la izquierda (`.trayecto-hud`). Nada entra escalonado ni cuenta hacia arriba; solo se mueven el marcador y el lugar señalado. Los filtros de la tabla usan el selector del sistema (lista con teclado y ARIA sobre un `<select>` oculto) y las fechas se eligen por día, sin el calendario nativo. Al imprimir: papel blanco, sin controles ni panel de datos, y la tabla completa.
9. **Mapa de calor: «¿Dónde se registraron más geos?»** (Benji, 04/12/2026: «no se va a tratar de tiempo, sino de geolocalizaciones… Ya no va a ser de menos tiempo a más tiempo, sino de menos geos a más geos»; del 02 al 04/12/2026 cada consulta pesaba el tiempo hasta la siguiente). Va en el HTML (modo «Recorrido / Mapa de calor», capa `heatmap` de MapLibre) y en el PDF (figura sobre las mismas calles más la tabla de los 5 lugares). La fórmula vive en `backend/app/adapters/reports/geo_counts.py` (antes `dwell.py`), con pruebas, y **«Casos» del sistema debe copiar exactamente estos números**:
   - **Geo:** una consulta con coordenadas. Una sin coordenadas no suma en ningún lugar.
   - **Sitio:** número + coordenadas redondeadas a 4 decimales. Se cuentan sus geos y se guardan la primera y la última.
   - **Normalización relativa al reporte:** `peso = geos_del_sitio / geos_del_sitio_con_más` (`heat_weight`): el sitio con más geos del reporte vale 1 y los demás se comparan con él.
   - **Rampa** (`HEAT_RAMP`; peso → color, opacidad), mate (Benji, 04/12/2026: «un poquito más mate»): azul acero, azul grisáceo, olivo, ocre y rojo óxido.

     | Peso | Color | Opacidad |
     |---|---|---|
     | 0 | `#2f5d78` | 0 |
     | 0.15 | `#2f5d78` | 0.35 |
     | 0.35 | `#4f8aa6` | 0.50 |
     | 0.55 | `#8f9e45` | 0.65 |
     | 0.75 | `#c4a443` | 0.80 |
     | 1 | `#a8473a` | 0.90 |

   - **Leyenda:** «Menos geos … Más geos» con marcas en geos (`heat_legend`): «1 geo», la mitad (si cae entre las dos) y las del sitio más caliente («12 geos»), cada una en su peso. Ningún texto del calor habla de tiempo.
   - **MapLibre:** `heatmap-weight = peso`; `heatmap-color` interpola la rampa sobre `heatmap-density`. El centro del núcleo gaussiano de MapLibre vale `peso × intensidad / √(2π)`, así que con **intensidad √(2π) ≈ 2.5066** la densidad en el centro de un sitio es su peso y el color cae en sus geos. Para no saturar cuando los sitios se enciman de lejos, la intensidad es `√(2π) ×` 0.5 en zoom 9, 0.75 en zoom 11 y 1 desde zoom 13. **Radio** (px): 18 en zoom 9, 34 en 11, 64 en 13, 120 en 15, 300 en 18 (interpolación lineal).
   - **PDF:** cada sitio es una mancha de 14 aros (WeasyPrint no pinta `radialGradient`) con el color y la opacidad de la rampa; su radio crece con la raíz del peso. Va sobre las calles claras con un velo blanco, y la leyenda en un recuadro blanco. La tabla «¿Dónde se registraron más geos?» lleva lugar (antena), geos, número, primera y última.
   - **HTML:** la ventana de cada sitio dice «N geos registradas aquí», con cuántas de cada número, la primera y la última. El peso se calcula contra `heat.maxGeos` (el sitio más caliente de todo el reporte), así que los colores no cambian al filtrar.
   - El JSON del HTML trae todos estos números (`heat.maxGeos`, `heat.ramp`, `heat.intensity`, `heat.radius`, `heat.legend`, y por sitio `geos`, `geosText`, `firstAt`, `lastAt` y `weight`): el script no inventa ninguno.

### Excepción a «sin servidores de mapas externos»

La sección 5.4 dice: «sin servidores de mapas externos». **Benji aceptó una excepción solo para los reportes.** Desde el 03/12/2026 queda así:

- la API no baja nada al armar un PDF o un HTML: las calles salen del mapa base propio, en disco;
- el PDF nunca se conecta a nadie;
- el HTML abierto con internet le pide a OpenFreeMap las teselas de la zona que se está mirando (capa en vivo, punto 7). OpenFreeMap ve la IP de quien abre el reporte y esa zona, nunca el número ni los datos del reporte. Sin internet, o con `REPORT_LIVE_TILES_URL` vacía, no se conecta a nadie;
- la aplicación sigue sin pedir nada a servidores de mapas externos.

## Alternativas consideradas

- **Opción 2: HTML con Python puro y PDF impreso desde el navegador.**
  - A favor: sin librerías ni paquetes del sistema nuevos.
  - En contra: el PDF no se genera solo, depende de cada navegador (márgenes, encabezados, saltos de página) y no se puede probar automáticamente. Tampoco quedaría igual al del monitor.
- **Opción 3: todo en el frontend.**
  - A favor: no toca el backend.
  - En contra: tiene los mismos problemas del PDF que la opción 2. Además, la bitácora dependería de que la pantalla avise, y no se podría confiar en ella.
- **Mapa del HTML sin calles** (fondo vectorial ligero): funciona sin internet, pero Benji prefirió ver calles. Queda como respaldo automático.
- **Solo pedir las calles en vivo al abrir el HTML** (así fue hasta el 02/12/2026, con el estilo `dark` de OpenFreeMap): sin internet, en una red que bloquea el dominio o bajo una CSP no había calles. Ahora la capa en vivo solo completa lo embebido.
- **Solo lo embebido, sin capa en vivo:** no se conecta a nadie, pero fuera del recorte no hay calles. Benji pidió las dos («mixto»); con `REPORT_LIVE_TILES_URL` vacía se queda así.
- **Teselas raster de OpenStreetMap guardadas en el archivo y en el PDF** (del 02 al 03/12/2026): la política de `tile.openstreetmap.org` no permite el uso sin conexión ni la bajada de teselas que nadie mira. Se quitaron.
- **Raster de `tile.openstreetmap.org` en vivo desde la página:** responde «Access blocked» a un navegador sin `Referer` (comprobado el 02/12/2026 desde `file://`).
- **Una librería de PMTiles o de Protocol Buffers en Python:** habría que instalarla (requiere aprobación). Los dos lectores mínimos (`pmtiles_file.py` y `vector_tile.py`) suman unas 750 líneas con sus docstrings, tienen pruebas con los ejemplos de cada especificación y se compararon con las librerías de JavaScript (`pmtiles` 4.5.0 del frontend y `@mapbox/vector-tile`).
- **Edificios en el PDF:** eran la mitad del SVG de la carpeta Demo (3 de 6 MB) y lo que más tardaba WeasyPrint; bajo el velo blanco casi no se ven.

## Consecuencias

- Tres dependencias más en Python (`jinja2`, `weasyprint`, `pypdf` en pruebas) y Pango en WSL y en la VM (F5).
- Las piezas copiadas del monitor (`report.css` y las fuentes) se comparan con `make verificar-copia`, como las demás (ADR-0001). Desde el rediseño del 02/12/2026 el PDF ya no usa `report.css`, la red de la portada (`cover.py`) ni Barlow; siguen en el repositorio hasta que Benji apruebe borrarlos.
- El HTML de la carpeta Demo pesa 7.12 MB (medido el 03/12/2026):
  - 55 teselas de los zooms 7 a 14 (3.29 MB de gzip, 4.39 MB en base64; las cortó el tope de bytes);
  - letras 0.55 MB, íconos 0.07 MB y capas del estilo 0.07 MB;
  - el resto, MapLibre con su worker, las fuentes y los datos.

  Sin calles, unos 1.9 MB. En el peor caso (tope de teselas lleno y letras de tamaño real) no pasa de 8 MB; lo comprueba `test_report_render.py`. Con la capa en vivo pesa lo mismo: solo cambia la CSP y una dirección. Para subir de versión MapLibre hay que reemplazar `vendor/` y su huella junto con el `package.json` del frontend; una prueba revisa que MapLibre siga arrancando un worker clásico con una URL `.cjs`.
- Armar el HTML tarda 0.7 s con la carpeta Demo: lee el disco, no baja nada. Corre en un hilo aparte, igual que el PDF.
- El PDF de la carpeta Demo (seis mapas) tarda unos 6 s con calles y 1.9 s sin ellas; pesa 1.0 MB contra 0.17 MB (medido el 03/12/2026, con la máquina cargada por otras tareas). La mayor parte es WeasyPrint con los trazos; dibujar las calles en Python toma 1.1 s. Corre en un hilo aparte para no frenar la API.
- El servidor (y la VM de la F5) necesita la carpeta del mapa base, la misma que ya sirve nginx al globo (1.32 GB, `make geo-copiar`). Sin ella los reportes salen sin calles, o solo con la capa en vivo en el HTML.
- Cuando el frontend cambie de versión `@protomaps/basemaps`, hay que volver a correr `node scripts/dev/estilo_mapa_reporte.mjs` y subir el `basemap-style.json` nuevo en el mismo commit, para que los reportes sigan viéndose como el globo.
- Con la capa en vivo, abrir el HTML con internet le dice a OpenFreeMap qué zona se mira (ver la excepción). Para un reporte que no debe conectarse a nadie se deja `REPORT_LIVE_TILES_URL` vacía.
- El reporte es una foto del momento: no se guarda en el servidor. Cada descarga se vuelve a armar y queda en la bitácora.
- Desde el 04/12/2026 el calor se compara con el sitio más caliente de cada reporte: el mismo número de geos puede pintar distinto en dos reportes, y por eso la leyenda lleva las cifras. Con consultas de un solo día en antenas distintas (como la carpeta «Demo final») cada sitio tiene una geo y el calor sale parejo.
- El PDF que llega con una búsqueda automática (`automatic_report.py`) usa todo el historial, las 500 consultas más recientes por número y el radio de fábrica (500 m).
