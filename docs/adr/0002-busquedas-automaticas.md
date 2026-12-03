# ADR-0002: Búsquedas automáticas con un reloj dentro de la API

- **Estado:** aceptado (01/12/2026). Benji: «si apruebo».
- **Fase:** F6.
- **Ampliado por:** [ADR-0006](0006-automaticas-cada-x-minutos-y-rango-de-fechas.md) en el punto 1 (el horario): además de horas fijas, «cada X minutos» y un rango de fechas.

## Contexto

Benji (30/11/2026): «Yo como usuario puedo automatizar mis búsquedas que yo quiero y pues se va a estar haciendo el rastreo cada cierto tiempo que yo ponga la búsqueda automática». Lo quiere «prácticamente similar» a los reportes del monitor, que le llegan por correo a las 7:00, 15:00 y 23:00 porque así los configuró.

Hasta aquí la especificación lo dejaba fuera: «Consultar el servicio de forma automática o programada» (sección 4) y «No hay worker de Celery» (sección 5.1).

Cómo lo hace el monitor (su ADR-0039, ADR-0045 y ADR-0046):

- **Horario:** cada persona elige horas del día y días de la semana, en hora de la Ciudad de México (`domain/schedule.py`). Hay un tope de horas al día y al menos una hora entre ellas.
- **Reloj:** Celery beat revisa cada minuto qué toca. Una tabla de «candados» (`delivery_schedule_claims`) evita lanzar dos veces lo mismo.
- **Correo:** sale por Composio desde una cuenta de Outlook o Gmail conectada, con una bandeja de envíos, reintentos y llave de idempotencia.

Aquí hay tres diferencias de fondo:

- **Cada corrida cuesta.** Es una consulta real a Telcel o Altán.
- **El resultado es sensible.** Es la ubicación de un teléfono.
- **La consulta ya corre en segundo plano dentro de la API** (`lookup_jobs.py`), sin worker.

Benji eligió (01/12/2026):

- horas fijas, como el monitor;
- aviso en el localizador más un correo **sin ubicación**;
- una **fecha de fin** obligatoria;
- que **todos** puedan automatizar, **con tope diario**.

## Decisión

1. **Horario como el del monitor.** Se copia `domain/schedule.py` sin cambios (ADR-0001), con estas reglas:
   - horas del día y días de la semana, máximo 8 horas al día y al menos 60 minutos entre ellas;
   - fecha de fin obligatoria, a 30 días o menos de hoy; al pasar, la búsqueda se apaga sola;
   - tope de **12 corridas al día por usuario y 48 por superusuario**, sumando todas sus búsquedas automáticas en el día de la semana con más corridas (como `check_daily_limit` del monitor).
2. **Reloj dentro de la API, sin Celery.** Una tarea de asyncio, que se crea en el `lifespan` de `app/main.py`, revisa cada minuto:
   - Lanza lo que tocó hace menos de **10 minutos** (`DUE_GRACE`, el mismo margen del monitor).
   - Si el reloj llega más tarde, la corrida queda como **omitida** y no se repite.
   - Antes de consultar, cada corrida se reserva con una fila de `automatic_lookup_runs`, cuya `run_key` (búsqueda y hora programada) es única. Si hubiera dos procesos de la API, solo uno la lanza.
   - Se activa o apaga con `AUTOMATIC_LOOKUPS_ENABLED`.
3. **La consulta es la misma de siempre.** Pasa por `RunLookup` a nombre de quien creó la búsqueda (`as_user`), con su freno por minuto. Queda en `lookups` como cualquier otra, con una columna nueva `automatic_lookup_id` que dice de qué búsqueda automática salió.
4. **Aviso por correo sin ubicación.**
   - Va al correo de la cuenta de la persona (`users.email`), sin destinatarios extra.
   - Asunto y cuerpo llevan el número tapado (`55 •••• 5088`), cómo salió (Exitoso o Error) y la hora. Nunca coordenadas, antena ni IMEI: eso se ve en el localizador.
   - Sale por **Composio**, con la misma cuenta conectada que usa el monitor (`COMPOSIO_API_KEY`, `COMPOSIO_USER_ID`, `MAIL_ACCOUNT_ID`, `MAIL_PROVIDER`).
   - Usa una bandeja propia (`automatic_notices`) con llave de idempotencia y las esperas de reintento del monitor: 1, 5, 15, 30, 60, 120 y 240 minutos.
   - Se apaga con `MAIL_ENABLED=false`, que es el valor por defecto.
5. **Sin borrar historia.**
   - Borrar una búsqueda automática la marca con `deleted_at`: sus corridas y sus consultas siguen en la bitácora.
   - Crear, cambiar, pausar y borrar quedan en `audit_log`, sin el número completo.

## Alternativas consideradas

- **Celery beat y worker, como el monitor.** Ya está probado allá, pero son dos procesos y una dependencia más que vigilar en la VM, para algo que dura segundos por minuto. Si la API llegara a tener varios procesos o el reloj se volviera pesado, la tabla de candados permite moverlo a un proceso aparte sin cambiar el esquema.
- **cron del sistema que llame a un endpoint.** Saca la lógica del código y de sus pruebas, y obliga a guardar una llave de sistema en el servidor.
- **«Cada N horas» en vez de horas fijas.** Benji eligió horas fijas: se sabe de antemano cuántas consultas va a gastar.
- **Correo con la ubicación, como los reportes del monitor.** Es más cómodo, pero la ubicación de un teléfono quedaría en buzones y servidores de correo fuera del control del módulo.
- **SMTP propio.** El monitor ya resolvió el envío con Composio y una cuenta que Benji autorizó. Reusarla evita otra credencial.

## Consecuencias

- La sección 4 de la especificación ya no excluye las consultas programadas, y la sección 5.1 describe el reloj.
- Se agrega la dependencia `composio` (`>=0.31,<0.32`, la del monitor) a la tabla de stack (sección 5.4).
- Si la API está apagada a la hora de una corrida, esa corrida se pierde (queda «omitida»). En la VM corre con systemd y se levanta sola (F5).
- `uvicorn --reload` (desarrollo) reinicia el reloj con cada cambio de código. A lo más se omite una corrida, que queda registrada.
- Cada corrida gasta una consulta real. El tope diario y la fecha de fin acotan el gasto, y la pantalla lo muestra antes de guardar: «21 consultas en total».
- Las pruebas nunca consultan a las compañías ni mandan correos. La verificación en la PC usa los números de prueba (`SOURCE_TEST_NUMBERS`).
