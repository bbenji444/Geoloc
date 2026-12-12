# Registro de cambios

Todos los cambios importantes del localizador se anotan aquí.
El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones siguen la regla `v0.<fase>.0` de `docs/ESPECIFICACION.md`, sección 13.
Qué hace cada fase está en la especificación; aquí va lo que cambió para quien usa el módulo.

## [Sin publicar]

### Agregado

- **Créditos de consulta (ADR-0010):** moneda con el saldo en la cápsula de la sesión (∞ para superusuarios), «Mis créditos» para pedir más (un superusuario aprueba; el pago es por fuera), Localizar no deja buscar sin créditos, y «Accesos → Créditos» para aprobar, rechazar y asignar saldos. El servidor (rutas `/credits`, migración 0013) revisa antes de preguntar a la compañía (409 `insufficient_credits`, contando las consultas en curso), cobra 1 crédito por consulta respondida (una vez en modo automático; errores y cancelaciones no cobran) y deja cada cambio en la bitácora; una automática sin créditos queda fallida y avisa. El saldo se actualiza solo con los avisos en vivo. Antes de confirmar una búsqueda (también volver a buscar y reintentar) o una automática se dice «Esto descontará N créditos de tu saldo» (1 consulta = 1 crédito), cuántos quedarán, o que al superusuario no se le descuentan.
- **Precio por compañía y panel de créditos (ADR-0011):** en «Accesos → Créditos» el superusuario cambia cuántos créditos cuesta una consulta a Telcel y a Altán (de 0 a 1 000; 0 es gratis), agrega compañías nuevas como AT&T con su precio («Sin conectar» hasta que exista su conexión) y las quita. El panel queda en secciones: resumen (solicitudes pendientes, créditos en saldos, personas sin créditos), precios, solicitudes (Aprobar y Rechazar), saldo de cada persona con «Recargar» (suma) y «Ajustar» (cantidad exacta), e historial. Cada confirmación dice cuánto se descontará con el precio de la compañía elegida («Esto descontará 6 créditos de tu saldo (2 consultas × 3 créditos, Telcel)»), y «Mis créditos» dice lo que cuesta cada una. El servidor cobra ese precio (migración 0014, rutas `/credits/prices` y `/credits/users/{id}/top-up`) y deja cada cambio en la bitácora.
- **Carpeta «Presentación final»:** `make presentacion-final USUARIOS=…` arma, para cada persona, la carpeta con 5550006666, 5550007777 y 5550008888 (100 geos cada uno desde el jueves 03/12/2026, para que el día de la presentación, el 09/12, «7 días» muestre las 100; por la Ciudad de México, con casa, trabajo y lugares en común, coincidencias, una automática de seguimiento y la ficha de cada equipo). Cada geo reporta su antena unos metros corrida (hasta 60 m), como en la vida real, y al rehacerla se conservan los nombres que se les pusieron a los números. No consulta a nadie; en la VM pide `CONFIRMO_PRODUCCION=si`.
- **Mapa de calor con números y en abanico:** cada zona caliente lleva una bolita con cuántas geos hay ahí (de lejos, las cercanas se suman en una). Al tocarla se abre en abanico: una bolita por geo, unida al centro con una línea y numerada por orden en el tiempo; tocar una abre su ficha técnica. Con más de 40, salen las primeras y el centro dice «+N». Reemplaza la ficha de la zona. Cada bolita lleva el color de su calor (de azul con pocas a mostaza y rojo con muchas), sin aro blanco: la orilla se difumina en un brillo que se funde con la mancha. Tocar una bolita grande (más de 15 geos que todavía se parte) primero acerca el mapa hasta que se separa en las geos cercanas pero distintas; las chicas se abren en abanico.
- En desarrollo, `AUTH_MODE=dev` respeta el rol que la persona tiene en la base: con `DEV_USER=prueba` se ve la pantalla de una persona normal.

### Cambiado

- **Sin decir de dónde salen los datos:** el PDF, el HTML y la ficha del equipo ya no nombran las fuentes de la ficha (antes «Fuentes: Wikipedia…», «listas públicas», el enlace de la foto), ni explican cómo se hace cada consulta, ni de dónde salen las calles. El HTML ya no lleva los comentarios internos de su código. Se quedan el autor y la licencia de la foto y el crédito de las calles en el mapa, que piden sus licencias.

- **PDF: antena y radio de 1 km:** en los mapas de la hoja de cada número, la última ubicación es una antena (torre azul marino, foco rojo y ondas de señal) con un radio fijo de 1 km en rojo, con resplandor y su rótulo «Radio 1 km», en lugar de la gota y el radio de la compañía (que sigue escrito en «Radio»). Si el número tiene una sola ubicación (o ninguna), ya no sale el recuadro gris de «Trayecto del número».

- **«Casos» muestra solo tus carpetas:** también al superusuario. Las de las demás personas están en «Accesos → Búsquedas», que ahora tiene dos vistas: «Consultas» (como antes) y «Carpetas», agrupadas por persona con su estado, sus números y el filtro abiertas, cerradas o todas. Se abren de solo lectura y «Volver a Búsquedas» regresa ahí. En «Precio por consulta» y «Mis créditos», Telcel y Altán llevan su logo.
- **Una sola compañía por consulta (ADR-0011):** `POST /lookups` exige `source`; ya no se pregunta a Telcel y Altán a la vez (Benji: «no estresamos al sistema»). Sin compañía responde 422.
- **Avisos de las consultas separan lo que se cobra:** «Sin resultado» (ámbar: la compañía la procesó sin ubicación; se descuenta 1 crédito), «Falló la compañía» (rojo: no se cobra) y «Sin conexión» (gris: el internet de la persona; la consulta sigue en el servidor). El historial, «Automáticas» y «Accesos → Búsquedas» usan los mismos tres colores, y al pasar el ratón se lee si se cobró.
- Búsquedas automáticas: el horario ahora es solo **inicio** (fecha y hora), **fin** (fecha y hora) y **cada cuánto** (minutos, horas o días), sin topes de ningún tipo (ADR-0009, migración 0012). Se quitan los días de la semana, las horas fijas, «cada X minutos», el tope de consultas al día y el de 30 días. Las ya guardadas siguen corriendo igual.
- Todos los campos de número (Localizar, el historial, «Accesos → Búsquedas», automáticas y «Agregar número» de Casos) solo aceptan dígitos y hasta 10; en Localizar, hasta 10 por renglón. Si se pega con +52, se le quita.
- En el historial, las consultas que hizo una búsqueda automática llevan un reloj verde (antes, un calendario cian).

## [0.8.0] - 2026-12-05

### Agregado

- **«Casos» recuerda los números prendidos (F7, ADR-0008):** los números que dejas prendidos con el ojo en «Números del caso», y cuál es el principal, siguen prendidos al volver a la carpeta o al recargar la página. Se guardan en el servidor para cada persona y cada carpeta (nunca en el navegador): el superusuario que abre la carpeta de otra persona guarda su propia vista sin cambiarle la suya. Sin nada guardado, como antes: solo el principal. Necesita la migración `0011`.
- **La pantalla se actualiza sola (F7, ADR-0007):** cuando una búsqueda automática corre en el servidor, o termina una consulta en otra pestaña, el historial, «Automáticas» (última y próxima corrida, «Ver corridas») y «Casos» (cuentas, última consulta, trayectos y coincidencias) se ponen al día en segundos, sin recargar. El globito del historial cuenta también las automáticas propias que trajeron ubicación. En «Accesos», el superusuario ve «Hay N búsquedas nuevas del equipo» con «Mostrar» (la lista no se pide sola porque cada revisión queda en la bitácora). Los avisos solo llevan ids, nunca números ni ubicaciones, y cada persona recibe solo los suyos (el superusuario, todos).
- **Satélites en la pantalla inicial (F7):** con el globo en reposo, veinticuatro satélites oscuros dan vueltas a la Tierra de forma casual, pasan por delante y se esconden detrás del planeta. Al empezar una búsqueda se desvanecen y queda la animación de siempre; con resultados en pantalla o de cerca no se ven.
- **Satélites durante la búsqueda (F7):** mientras se busca, cinco satélites orbitan sobre el globo y mandan haces de señal a antenas de tierra en distintas ciudades del mundo. Giran con el globo y se apagan junto con la esfera del radar al terminar.
- **Reportes de carpetas y consultas (F7, ADR-0005)**
  - «Generar reporte» en cada carpeta (también las ajenas que ve el superusuario), en la ficha de un resultado y en cada renglón del historial.
  - PDF como el del monitor: portada, resumen, números, mapa del trayecto, tabla de consultas con antena e IMEI, fichas del equipo, búsquedas automáticas y anexo.
  - HTML interactivo de un solo archivo: mapa con calles guardadas dentro del archivo (se ve sin internet y con doble clic), reproducción del trayecto 1× a 8×, filtros por número, compañía y fecha, detalle de cada consulta, gráfica de velocidad y fichas del equipo.
  - Cada reporte queda en la bitácora (quién, de qué y en qué formato), sin el número completo.
  - En el HTML, cada ficha de equipo dice a qué número(s) pertenece: un rótulo por número con su letra, su color, el número con espacios y su etiqueta (todos, si varios números usaron el mismo equipo).
  - «make demo-final» arma también la ficha de cada equipo (foto y características) y ya no quita los números que se agregaron a mano a la carpeta «Demo final». El 5550008888 pasa de Moto G84 (sin artículo en Wikipedia, salía sin foto ni datos) a Moto G54 5G.
- **Automáticas cada X minutos y con rango de fechas (F7, ADR-0006)**
  - Además de horas fijas, «Cada X minutos»: hora de inicio, cada 10, 15, 20, 30, 45, 60, 90 o 120 minutos (u otro de 10 a 720) y hasta cuándo, por cantidad o por hora de fin. Ejemplo: los jueves, cada 30 minutos desde las 14:00, 6 consultas.
  - Rango de fechas opcional («Desde … hasta …»): fuera de él no corre ninguna y al terminar se apaga sola.
  - El formulario dice la regla en palabras y las próximas consultas antes de guardar; cada tarjeta dice su regla y la siguiente.

### Cambiado

- **«Casos» rediseñado (F7, Benji, 05/12/2026)**
  - Cada número carga todas sus consultas, y arriba del mapa se elige el periodo: Hoy, 7 días, 30 días, Todo (de fábrica) o Fechas. La lista de números, el mapa y el reporte usan el mismo periodo. Se quitó «Consultas del historial».
  - Colores mate, con un relieve discreto y sin brillos, en «Casos» y en los reportes. Ya no hay vista dividida.
  - El panel de datos va vertical, angosto y pegado a la izquierda del mapa: número, parada con su compañía, hora, lugar y recorrido, sin velocidad. Se pliega tocando su cabeza.
  - Arriba a la derecha, el interruptor «Todo el trazado». Al reproducir en «Vista general», la cámara ya no persigue al marcador.
  - «Cámara:» muestra el color de cada número. En «Vista en globo», la fila de arriba lleva solo los números.
  - Mapa de calor por geos: la leyenda va «de menos geos a más geos» y al tocar una zona dice cuántos geos tiene.
  - Coincidencias: el radio se ajusta ahí mismo (0.5 km de fábrica, de 100 m a 5 km). Al elegir una, el mapa vuela a ella y abre una ficha con los dos números, la distancia y los minutos.
  - Las automáticas salen en el panel de «Localizar». Sus corridas se listan en una sola columna, en orden.
- **Reporte de una carpeta igual que la pantalla (F7, ADR-0005):** lleva el periodo y el radio de coincidencias elegidos, los números en el orden de la lista con la misma letra y el mismo color (también el que se le cambió a mano a un número), y en el HTML el mismo panel de datos vertical.

- **Letras de los mapas del PDF (F7, ADR-0005):** los nombres de calles y colonias, la escala, la leyenda del calor, las marcas A1/B1 y la «N» del norte van en Orbitron, como el resto del PDF. Los nombres se acomodan con el ancho real de la letra (no se salen de su calle ni se meten bajo la escala o el norte) y las marcas crecen lo justo para su etiqueta.
- **Logo de Oráculo en el PDF (F7, ADR-0005):** la banda azul marino de cada hoja lleva el logo de Oráculo (el mismo vector de la interfaz) a la izquierda del número.
- **Diseño del PDF (F7, ADR-0005):** con el formato del ejemplo pero la identidad del sistema: azul marino con el cian de Oráculo como acento discreto, rótulos chicos en mayúsculas espaciadas, esquinas rectas (marcas A1/B1 rectangulares, también en los mapas) y tablas con líneas horizontales y zebra tenue.
- **Textos del PDF (F7, ADR-0005):** los rótulos del reporte en PDF ya son los del sistema y no los del reporte de ejemplo: «Número 55 …» en la banda, «Ubicación de la antena» (coordenadas y radio), «Red» (MCC-MNC, LAC, Cell ID, resultado), «Dispositivo» (modelo, IMEI), «Trayecto del número» y la tabla «Consultas» (N.º, fecha y hora, compañía, coordenadas, radio, tramo).
- **Tope diario de las automáticas (F7, ADR-0006):** se suma por fecha (la que tiene más consultas en los próximos 30 días), no por día de la semana: dos búsquedas en semanas distintas ya no se estorban.
- **Torre celular en cada zona (F7):** en el centro de una zona encontrada ya no hay una columna de luz, sino una torre de celosía con tres paneles, plato de microondas, punta dorada que parpadea y ondas de señal que salen hacia la zona.
- Con «Menos movimiento» del sistema, la torre y los satélites quedan quietos y no piden cuadros de más.
- **Calles de los reportes desde el mapa base propio (ADR-0005, punto 7):** el PDF y el HTML ya no bajan teselas de OpenStreetMap (su política no lo permite); usan el mismo mapa del globo. El HTML es mixto: sin internet se ven calles y nombres con el recorte que lleva dentro, y con internet una capa en vivo de OpenFreeMap rellena lo que queda fuera. En el PDF las calles salen nítidas, con nombres de colonias y calles.
- **HTML del reporte con el diseño del sistema:** botones, segmentados, cifras y paneles como los de la interfaz (tinte cian, 4 px, Orbitron y Roboto, también en los créditos y las ventanas del mapa); menos color: el de cada número en su trayecto y la rampa del calor solo en el mapa. Al tocar una zona del mapa de calor sale su tiempo total, cuántas consultas y la primera y la última vez.

### Corregido

- **Al cambiar de persona en la misma pestaña no queda nada de la anterior:** si Oráculo manda la llave de otra persona sin pasar por «Salir», al volver a la pestaña la pantalla olvida el historial de la sesión, las carpetas, las automáticas y todo lo cargado, igual que al salir. Al salir o cambiar de persona también se olvidan la carpeta abierta y sus números a la vista, el número que «Automatizar» deja en el formulario, el radio de coincidencias y el aviso de búsquedas nuevas del equipo.
- **Los números de una carpeta ya no cambian de color al agregar otro (F7):** el color de fábrica de cada número sale de su orden de alta: el primero que entró va en azul acero y cada número nuevo toma el color siguiente. Antes dependía de su lugar en la lista (el más reciente arriba), así que al agregar uno los demás cambiaban de color en el mapa, la lista, «Cámara:» y el reporte. La lista y las letras del reporte no cambian (la A sigue siendo el de arriba), y el color elegido a mano sigue mandando. En las carpetas que ya existían los colores de fábrica se invierten (en «Demo final», el 5550009999 queda en azul acero y el 5550006666 pasa a lavanda). Al quitar un número, los que entraron después bajan un color.
- **El mapa del HTML del reporte no cargaba** al abrir el archivo descargado en Chrome: el worker de MapLibre no arrancaba desde `file://` y las calles se pedían a internet al abrirlo. Ahora el worker es clásico y las calles van dentro del archivo (se ve igual sin red).

## [0.7.0] - 2026-12-02

Primera versión etiquetada. Junta las fases F0 a F4, F6 y F7. La F5 (VM e integración con Oráculo) sigue pendiente.

### Agregado

- **Base del módulo (F0 a F2)**
  - Servicios propios que no chocan con el monitor: PostgreSQL 5433, Redis 6380, API 8001 y nginx 8081.
  - Piezas copiadas del monitor (ADR-0001), con su inventario en `docs/piezas-del-monitor.md`.
  - Pantalla homologada con el monitor: barra de secciones, globo y fondo espacial.
  - Acceso con llave por persona y sección «Accesos».
- **Fuentes (F3)**
  - Adaptador HTTP para Telcel y Altán.
  - Bitácora de auditoría `lookups` y freno de consultas por persona.
- **Consulta y globo (F4)**
  - Buscador con fuente, tarjeta de detalle, vuelo al punto y marcadores.
  - Historial guardado en el servidor, en una sola lista y con búsqueda por número.
- **Búsquedas automáticas (F6, ADR-0002)**
  - Consultas programadas por número, con límite diario y aviso por correo.
- **Carpetas de casos (F7, ADR-0003)**
  - Cada usuario ve sus propias carpetas.
  - Cada carpeta tiene un trayecto animado: Play, pausa, velocidades 1× a 8×, «Perseguir» y un HUD con hora, lugar, recorrido y velocidad.
  - De forma opcional, el trayecto puede incluir todo el historial del número.
- **Ficha del equipo por IMEI (F7, ADR-0004)**
  - Muestra la foto y las características del equipo, sacadas de fuentes gratuitas y públicas.
  - La lista de TAC se guarda en la base y la ficha técnica sale de Wikidata, Wikipedia y Wikimedia Commons.
- **Superusuarios (F7)**
  - Ven el historial de búsquedas de todos los usuarios, con filtros.

### Cambiado

- **Ficha de un punto (F7)**
  - Se abre en una ventana a la derecha, con efecto vidrio, sin tapar el historial.
  - Mientras una ficha está abierta, el globo no gira solo.
- **Fichas de los números (F7)**
  - Ya no se amontonan en el mismo punto.
- **Paneles y controles (F7)**
  - Los paneles de consulta e historial tienen efecto vidrio.
  - Los desplegables están animados.
  - El historial permite seleccionar y deseleccionar todo.
- **Celular (F7)**
  - La vista de celular tiene prioridad en todas las secciones.

### Base de datos

Migraciones 0001 a 0007; se aplican con `make migrate`.
- 0006, carpetas de casos: con RLS forzada.
- 0007, ficha del equipo.

[0.8.0]: https://github.com/bbenji444/Geoloc/releases/tag/v0.8.0
[0.7.0]: https://github.com/bbenji444/Geoloc/releases/tag/v0.7.0
