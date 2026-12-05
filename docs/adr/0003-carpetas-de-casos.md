# ADR-0003: Carpetas de casos y trayecto armado con las consultas guardadas

- **Estado:** aceptado (01/12/2026). Benji: «lo que queremos es tener el rastreo de todo». El punto 4 cambió el 04/12/2026: todas las consultas de cada número, por periodo.
- **Fase:** F7.

## Contexto

Benji (01/12/2026) pidió ordenar los números por caso y ver por dónde anduvo cada uno, «súper pro tipo videojuego», con las animaciones bien cuidadas.

Hasta la F6 cada consulta vive suelta en el historial (sección 9.4). Las búsquedas automáticas (ADR-0002) ya repiten una consulta a horas fijas, pero nada junta esos puntos en un recorrido ni los agrupa por investigación.

Hay que resolver cinco cosas:

- **Quién ve qué.** Cada persona trabaja sus propios casos. El superusuario necesita ver todo para supervisar, pero no debe cambiar el trabajo de otros.
- **Qué consultas cuentan para un caso.** Un número pudo consultarse mucho antes de abrir la carpeta, por otro motivo.
- **De dónde salen los puntos.** Hay que decidir si se guarda un trayecto aparte o se usa lo que ya está en `lookups`.
- **Cómo se sigue un número.** Seguirlo «cada X minutos» sin inventar otro reloj.
- **Cómo se ve.** Un recorrido que se reproduce como video, sin trabarse con cientos de puntos y respetando «reducir movimiento».

## Decisión

1. **Tres tablas nuevas** (migración `0006`, después de la `0005` de la F6):
   - `cases`: nombre, notas, estado (`open` o `closed`), fechas y dueño. Borrar pone `deleted_at`; nada más se toca.
   - `case_numbers`: los números de cada carpeta, con etiqueta («Sospechoso 1») y `added_at`. Un número puede estar en varias carpetas, pero una sola vez en cada una. Si se le puso seguimiento, guarda su `automatic_lookup_id`.
   - `case_lookups`: consultas de antes que alguien ligó a mano con «Agregar a caso». Sin uso desde el 04/12/2026 (punto 4); la tabla se queda, sin borrar nada.
2. **Seguridad por filas igual que en `lookups` y en la F6.** Cada quien lee las suyas; el superusuario y el sistema leen todas. **Crear, cambiar y quitar es solo del dueño**, también para el superusuario: él ve las carpetas de otros en modo lectura. La API lo repite (403 `case_forbidden`) para dar un mensaje claro. En una carpeta cerrada no se agregan ni se quitan números ni se ponen seguimientos hasta reabrirla (409 `case_closed`); su trayecto se sigue viendo.
3. **El trayecto no se guarda: se arma con `lookups`.** Toma las consultas del número que hizo el dueño de la carpeta en el periodo que se pide, sin las canceladas, hasta **500** (las más recientes; la API avisa si había más), en **orden de hora**. Así no hay dos verdades: lo que se ve en el trayecto es lo mismo que está en el historial y en la bitácora.
4. **Qué cuenta para el caso** (Benji, 04/12/2026: «quiero que me muestre todas las geolocalizaciones que tenga ese número… no importa si es antes o después de que se agregó al caso», y que se pueda ver «de tal fecha a tal fecha»). Cuentan **todas** las consultas que hizo la dueña de la carpeta con ese número, antes o después de agregarlo, también las de su seguimiento automático, sin las canceladas. Se pide un **periodo** de días de la Ciudad de México (`fromDate` y `toDate`, los dos inclusive: entra hasta las 23:59:59 de `toDate`); sin él, todo el historial. De cada número la carpeta dice sus **geos** (consultas con coordenadas), la primera y la última. Ya no se ligan consultas a mano: `case_lookups` no se lee ni se escribe, y `POST /cases/{id}/history/lookups` se quitó. *Antes* (01 al 04/12/2026) contaban las que se ligaban a mano y las hechas desde que el número entró a la carpeta (`added_at`); el 03/12/2026 se había quitado el interruptor «Todo su historial» del reproductor. El reporte usa el mismo periodo (ADR-0005).
5. **Seguir un número reutiliza la F6.** «Seguir cada X minutos» crea una búsqueda automática normal: horas desde una hora de inicio, cada X minutos (60 o más) y hasta 8 al día, con su fecha de fin y su correo opcional. Valen el tope diario de la F6 (12 o 48) y sus reglas. La carpeta solo anota cuál es. Quitar el número de la carpeta **no** borra su búsqueda automática: se pausa o se borra desde «Automáticas».
6. **El reproductor vive en el navegador.** La API manda los puntos y el navegador arma la línea de tiempo:
   - **Tiempos:** todos los tramos duran igual (3 s a 1×), con una pausa breve en cada antena. Si se usaran las horas reales, un hueco de una noche congelaría la pantalla.
   - **Velocidades:** 1×, 2×, 4× y 8×.
   - **Paradas sin coordenadas:** aparecen en la línea de tiempo, pero el marcador sigue de largo.
   - **En pantalla:** el marcador viaja por arcos de círculo máximo, deja una estela que se dibuja poco a poco y muestra el radio de la antena en cada parada. La cámara lo persigue, inclinada, y el HUD dice hora, lugar, recorrido y velocidad estimada.
   - **Velocidad estimada:** es la distancia en línea recta entre antenas dividida entre el tiempo que pasó. Lo dice así para que nadie la tome por la velocidad real.
   - **Reducir movimiento:** va de parada en parada, sin vuelos ni suavizado.
7. **«Agregar a caso» es una pieza reutilizable** (`components/Cases/AddToCase.tsx`). Ya está en el historial. La ficha la integrará cuando termine su rediseño, que va en otra rama.

## Alternativas consideradas

- **Guardar el trayecto en su propia tabla (copiar puntos).** Duplica datos sensibles y se desincroniza de la bitácora. Descartada: los puntos ya están en `lookups`.
- **Ligar a mano las consultas de antes** (así fue del 01 al 04/12/2026): apartaba las consultas de otras investigaciones, pero eran pasos de más y se quedaban geos fuera del caso. El periodo resuelve lo mismo con menos pasos.
- **Todo el historial del número, sin periodo.** Mezcla consultas de otras investigaciones sin poder acotarlas; es lo que se ve si no se elige periodo.
- **Que el superusuario pueda editar las carpetas de todos.** Permite corregir errores ajenos, pero cualquiera podría cambiar el trabajo de otro sin que esa persona lo note. Descartada; si hace falta, se decide con otro ADR.
- **Un reloj propio para el seguimiento.** Habría dos relojes y dos topes. Descartada: la F6 ya tiene reloj, candado contra corridas dobles, tope y correo.
- **Reproducir con las horas reales.** Es más fiel al tiempo, pero un hueco largo deja la pantalla quieta minutos enteros. La hora real se muestra en el HUD y en la línea de tiempo.
- **Seguir cada menos de 60 minutos.** El horario copiado del monitor (`schedule.py`) exige 60 minutos entre corridas, y cada corrida es una consulta real. Para bajar ese mínimo habría que apartarse de la pieza copiada, y eso pide otro ADR.

## Consecuencias

- La migración `0006` va después de la `0005`. Si otras ramas traen migraciones (`0007`, `0008`), se encadenan al integrar.
- El trayecto es tan bueno como las consultas que haya. Si una compañía no trae coordenadas, esa parada sale sin punto.
- El superusuario supervisa sin poder cambiar nada ajeno: las carpetas de otros dicen «Solo lectura».
- Seguir un número gasta del mismo tope diario que las búsquedas automáticas. Si el tope estorba, se sube en la configuración de la F6, no aquí.
- Con mucho movimiento, el trayecto se recorta a los 500 puntos más recientes del periodo y lo dice (`truncated`); para ver los anteriores se acota el periodo.
- Desde el 04/12/2026 las carpetas que ya existían muestran todas las consultas de sus números, también las de antes de agregarlos. Lo que se ligó a mano se queda en `case_lookups` sin usarse; no hizo falta migración.
