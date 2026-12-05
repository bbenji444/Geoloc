# ADR-0007: Avisos en vivo para que la pantalla se actualice sola

- **Estado:** propuesto (04/12/2026), pendiente de la revisión de Benji.
- **Fase:** F7 (ajuste).

## Contexto

Benji (04/12/2026): una búsqueda automática corrió a las 12:50 en el servidor, pero «Localizar» (el historial, el globito del historial), «Automáticas» y «Casos» no la mostraron hasta recargar la página. Quiere que todo se actualice en tiempo real: el historial, las automáticas (última y próxima corrida, «Ver corridas»), las carpetas (cuentas, última consulta, puntos del trayecto, coincidencias), las búsquedas del equipo en «Accesos» y el globito del historial.

Hasta ahora la pantalla solo se enteraba de lo que hacía ella misma: el historial se volvía a pedir cuando terminaba una consulta **de esa pestaña**; «Automáticas» y las carpetas abiertas, cada minuto; la lista de carpetas y el historial, nunca solos. Lo que corre en el servidor (el reloj de las automáticas, ADR-0002) o en otra pestaña no avisaba a nadie.

## Decisión

1. **Avisos de cambio, solo con ids.** Cada vez que algo cambia en el servidor se deja un aviso `{tipo, id, dueño, automática, con ubicación}` (`domain/changes.py`):
   - `lookup`: cada consulta guardada en la bitácora (a mano o de una automática, también con error o cancelada; `RunLookup._save`);
   - `automatic`: el reloj reserva, omite o termina una corrida, o la persona crea, cambia o borra una automática;
   - `case`: se crea, cambia o borra una carpeta, o se agrega o quita un número o su seguimiento.

   Un aviso **nunca** lleva el número, ubicaciones, nombres ni correos. La pantalla, al recibirlo, vuelve a pedir lo suyo por las rutas de siempre, que aplican los permisos y la seguridad por filas.
2. **Un stream de Redis** (`localizador:cambios`, `adapters/cache/redis_changes.py`) en lugar de `PUBLISH`/`SUBSCRIBE`: cualquier proceso escribe (`XADD`, se guardan los últimos 2000) y todos leen (`XREAD BLOCK`). Cada aviso tiene un id ordenado y el mismo en todos los procesos, así que una pantalla que se reconecta pide «lo que pasó después de mi último id» (`XRANGE`) y no se pierde nada. Si Redis no responde, publicar solo deja una advertencia en el log: la consulta sigue.
3. **Un repartidor por proceso** (`ChangeHub`): escucha el stream una sola vez y lo reparte a las pantallas conectadas, cada una con su fila. Con 20 pestañas abiertas sigue habiendo una sola lectura de Redis por proceso.
4. **`GET /api/v1/events`, con Server-Sent Events** (`api/v1/events.py`). Pasa por el mismo candado que las demás rutas (cookie o llave; detrás de Oráculo, la llave que pone el gateway). Manda:
   - `ready` con el id desde donde sigue;
   - `change` con `{type, id, mine, automatic, located}`;
   - `resync` cuando ya no se sabe qué se perdió (la pantalla vuelve a pedir todo);
   - `: ping` cada `EVENTS_HEARTBEAT_SECONDS` (15 s) para que nadie corte una conexión callada.

   **Quién recibe qué** (`Change.visible_to`): la misma regla que la base: cada quien lo suyo; el superusuario, todo. El dueño nunca sale del servidor; `mine` solo dice si es de quien está viendo.

   Cada conexión dura a lo más `EVENTS_STREAM_MAX_SECONDS` (240 s): queda por debajo del corte de 300 s del gateway de Oráculo y la llave se vuelve a revisar seguido (una llave revocada deja de recibir avisos en minutos). Al apagar la API, sus flujos se cierran con la señal de apagado: sin eso, uvicorn esperaría a que cada pestaña se desconectara antes de reiniciar (`--reload` en la PC, despliegues).
5. **En la pantalla, una sola conexión por pestaña** (`components/LiveUpdatesProvider.tsx`, `hooks/liveUpdates.ts`), que con cada aviso invalida las llaves de TanStack Query:
   - consulta propia → historial y carpetas; si la hizo una automática, también «Automáticas» y, si trajo ubicación, el globito del historial;
   - consulta ajena (superusuario) → carpetas, y el aviso «Hay N búsquedas nuevas del equipo» en «Accesos»;
   - automática → «Automáticas» (si es propia) y carpetas; carpeta → carpetas.

   Los avisos que llegan juntos se juntan 300 ms. Si la conexión se cae, se reconecta con espera creciente (1 s → 60 s) y con `?after=<último id>`. Con la pestaña oculta más de 30 s se cierra (el navegador abre pocas conexiones por servidor y varias pestañas ocultas las acabarían) y al volver se pone al día.
6. **«Búsquedas» de «Accesos» no se vuelve a pedir sola:** cada vez que se pide su primera página queda una revisión en la bitácora de auditoría (quién vio las búsquedas de otros). Se avisa «Hay N búsquedas nuevas del equipo · Mostrar» y la persona decide; así la bitácora sigue diciendo cuándo alguien revisó.
7. **Lo de antes sigue de respaldo:** «Automáticas» y las carpetas abiertas se siguen pidiendo cada minuto, y TanStack Query vuelve a pedir al regresar a la ventana. Si un proxy no dejara pasar los avisos, la pantalla queda como estaba.
8. **nginx:** `location = /api/v1/events` sin búfer (`proxy_buffering off`), sin gzip y con `proxy_read_timeout 300s`; la API además manda `X-Accel-Buffering: no`.

## Alternativas consideradas

- **Preguntar cada 5 s «¿qué cambió desde X?».** Más sencillo y sin conexiones largas, pero con 20 pestañas son 240 peticiones por minuto que casi siempre responden «nada», y aun así el cambio tarda hasta 5 s. Queda como respaldo la revisión cada minuto que ya existía.
- **WebSockets.** Sirven para hablar en los dos sentidos; aquí solo habla el servidor. SSE es HTTP normal: pasa por el mismo candado, por nginx y por el gateway sin configuración especial, y el navegador lo trae de serie.
- **`PUBLISH`/`SUBSCRIBE` de Redis.** No guarda nada: lo publicado mientras una pantalla se reconecta se pierde y habría que volver a pedir todo en cada reconexión (cada 4 minutos, por el corte del gateway).
- **`LISTEN`/`NOTIFY` de PostgreSQL.** Funciona entre procesos, pero tampoco guarda lo perdido y ocupa una conexión de la base por proceso, siempre abierta.
- **Mandar los datos en el aviso.** Ahorraría una petición, pero el aviso tendría que repetir los permisos de cada ruta y llevaría números y ubicaciones por un canal más; con ids, las rutas de siempre deciden qué ve cada quien.
- **Volver a pedir «Búsquedas» del equipo sola.** Dejaría una revisión en la bitácora con cada consulta de cualquier persona, y la bitácora dejaría de decir quién revisó de verdad.

## Consecuencias

- Lo que corre en el servidor aparece en segundos en todas las pestañas abiertas: el historial, «Automáticas», «Casos» y el globito, sin recargar.
- Cada pestaña visible mantiene una conexión HTTP abierta. Con HTTP/1.1 el navegador abre unas 6 por servidor: por eso las pestañas ocultas se desconectan. Con muchas ventanas visibles a la vez se podría llegar al tope.
- El globo y «Consultas en curso» siguen mostrando solo lo que se lanzó en la pestaña: una automática aparece en el historial (y sube el globito), pero la cámara no vuela sola a algo que la persona no pidió.
- `scripts/demo_final.py` escribe en la base sin avisar: después de `make demo-final`, las pantallas abiertas lo ven a más tardar en un minuto (o al recargar).
- **Al desplegar:** regenerar la configuración de nginx (`make up` lo hace) para que tome `location = /api/v1/events`; revisar que el gateway de Oráculo no junte la respuesta (`text/event-stream`) en un búfer. Si lo hiciera, la pantalla sigue funcionando con la revisión de cada minuto. Variables nuevas (opcionales): `EVENTS_HEARTBEAT_SECONDS` y `EVENTS_STREAM_MAX_SECONDS`.
