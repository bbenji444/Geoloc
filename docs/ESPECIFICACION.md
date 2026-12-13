# Especificación — `localizador` (nombre provisional)

- **Estado:** 0.6. La 0.4 la aprobó Benji el 25/11/2026 para empezar la F0; la 0.5 (26/11/2026) fijó el contrato normalizado de la F4 y la 0.6 (26/11/2026) lo cambia al formato real de Telcel: antena, radio, red y dispositivo (secciones 7.2, 9.3 y 9.5). Las demás preguntas de la sección 15 siguen abiertas.
- **Fecha:** 25/11/2026.
- **Proyecto hermano:** Monitor de Noticias (`../monitor-noticias`), del que se copian el globo, la estética y el acceso.

Este documento dice **qué** construimos. **Cómo** trabajamos está en `CLAUDE.md`.

---

## 1. Visión

Un analista de Oráculo tiene un identificador y necesita saber **dónde está** lo que ese identificador representa. Hoy esa respuesta existe en un servicio REST interno, pero llega como texto: un par de coordenadas y unos códigos que hay que copiar a otro mapa.

El módulo convierte esa respuesta en algo que se ve:

1. el analista escribe el identificador en un buscador;
2. el backend consulta el servicio interno;
3. el globo vuela al punto y lo marca;
4. una tarjeta muestra todos los datos.

Todo esto dentro de Oráculo, con el mismo aspecto que el Monitor de Noticias.

**Qué lo hace valioso:**

- **No hay que salir de Oráculo** ni copiar coordenadas a otro mapa.
- **Se ve igual que el resto del sistema.** Quien ya usa el monitor no necesita aprender nada nuevo.
- **Cada consulta queda auditada:** quién consultó qué y cuándo.
- **Varias consultas en una sesión** se pueden comparar y revisitar sin volver a escribirlas.

**Lo que no es:** no es un buscador de noticias, no guarda un catálogo propio de ubicaciones y no consulta el servicio por su cuenta. Solo consulta cuando el analista lo pide.

---

## 2. Glosario

| Término | Significado |
|---|---|
| **Servicio interno** | El servicio REST que ya existe (lo administra el jefe de Benji) y que responde con la ubicación de un identificador. |
| **Fuente** | Cada uno de los dos endpoints del servicio interno. Ambos tienen el mismo contrato; se distinguen como fuente A y fuente B (nombres provisionales, ver sección 15). |
| **Identificador** (`query`) | Lo que escribe el analista. Ejemplo: `REF-1001`. |
| **Consulta** (*lookup*) | Una petición del analista: un identificador contra una fuente, con su resultado. |
| **Ubicación** (*location*) | La respuesta normalizada del adaptador (sección 7.2): etiqueta, códigos y coordenadas. |
| **Adaptador** | La pieza del backend que habla con una fuente y traduce su respuesta cruda a una ubicación. |
| **Tarjeta** | El bloque del panel izquierdo que muestra una ubicación. |
| **Historial** | Todas las consultas propias, guardadas en el servidor, de la más nueva a la más vieja (sección 9.4). |
| **Sesión** | Lo que llegó o se abrió en la pestaña, con su número de orden (el de su punto en el globo). Se borra al cerrarla. |
| **Pieza copiada** | Archivo traído del monitor sin cambios (ADR-0001). |

---

## 3. Historias de uso

> **VERIFICAR con Benji:** estas historias están armadas con lo que se sabe hoy. Hace falta confirmar qué representa en la realidad un identificador y qué hace el analista con la respuesta.

**H1 — Ubicar un identificador.**
Ana entra a Oráculo y abre el módulo desde el hub. Ve el mismo globo del monitor girando despacio, la barra de secciones a la izquierda y, junto a ella, un panel flotante con un buscador.

1. Escribe `REF-1001` y presiona Enter.
2. El botón cambia a «Consultando…» y el globo deja de girar.
3. En uno o dos segundos el globo vuela a la Ciudad de México y aparece un marcador cian con su pulso.
4. En el panel aparece la tarjeta: «Nodo Principal A3522», el identificador, el `id` 24449030, la zona 595, la región 334-20, las coordenadas 19.4234, −99.1252 y el enlace «Abrir en Google Maps».

**H2 — Comparar varias consultas.**
Ana consulta tres identificadores seguidos. Cada uno queda en «Consultas recientes» con su etiqueta y su hora.

- Al tocar uno, el globo vuela a ese punto y la tarjeta cambia, **sin volver a consultar** el servicio.
- Los tres marcadores siguen en el globo. El de la consulta elegida resalta.

**H3 — El identificador no existe.**
Ana escribe mal un identificador. La tarjeta dice «No se encontró ese identificador en la fuente A» y el globo no se mueve. La consulta fallida también queda en la bitácora.

**H4 — Sin coordenadas.**
La fuente conoce el identificador pero no trae ubicación. La tarjeta muestra los datos que sí llegaron con la nota «Sin coordenadas». No se pinta marcador ni se vuela a ningún lado.

**H5 — La fuente no responde.**
El servicio interno está caído. Después de los reintentos, la tarjeta dice «La fuente A no respondió. Intenta de nuevo en unos minutos.», con un botón «Reintentar». La pantalla no se congela.

**H6 — Auditoría.**
El superusuario abre «Accesos» (la misma pestaña del monitor) y ve en la bitácora quién consultó qué identificador, contra qué fuente, cuándo y con qué resultado. Está en «Accesos» → «Búsquedas» (01/12/2026): las consultas de todas las personas con filtros por persona, resultado, compañía, días, número y si fue a mano o automática; un resumen por persona arriba (cuántas, % exitosas, la última); «Exportar CSV» de todo lo filtrado (hasta 5000) y, al tocar una con ubicación, se abre en «Localizar» y el globo vuela a ella. Revisarlas también queda en la bitácora de auditoría.

---

## 4. Alcance

**Entra en la versión 1:**

- Buscador de un identificador con elección de fuente.
- Consulta bajo demanda, con estado de carga y manejo de errores (H3, H4 y H5).
- Tarjeta de detalle con todos los campos de la ubicación.
- Vuelo del globo al punto y marcador animado.
- Historial: todas las consultas propias, de la más nueva a la más vieja; se abren sin volver a consultar.
- Filtros sobre el historial (sección 9.4).
- Acceso por llave y gateway de Oráculo, igual que el monitor.
- Bitácora de auditoría de cada consulta.
- Despliegue en una VM de Proxmox con systemd.
- Carpetas de casos con el trayecto de cada número (F7, ADR-0003; Benji, 01/12/2026: «lo que queremos es tener el rastreo de todo»): sección 9.8.

**No entra (por ahora):**

- Consultas en lote (varios identificadores de una vez).
- ~~Historial persistente entre sesiones para el analista.~~ Entró el 29/11/2026 (Benji: «permitas ver el historial de todas mis búsquedas»): cada quien ve sus consultas guardadas (sección 9.4); la bitácora completa la sigue viendo solo el superusuario.
- ~~Reportes PDF o exportación.~~ Entró el 02/12/2026 (ADR-0005; Benji: «que me pueda dar tanto un PDF como un HTML dinámico»): reporte de una carpeta de caso o de una consulta del historial, en PDF o en HTML interactivo (sección 9.9). Sigue fuera la exportación de datos (CSV, GeoJSON).
- Capas geográficas de INEGI (estados, municipios). Si hace falta mostrar en qué municipio cae el punto, se decide después con un ADR.
- ~~Consultar el servicio de forma automática o programada.~~ Entró el 01/12/2026 (F6, ADR-0002; Benji: «automatizar mis búsquedas… cada cierto tiempo que yo ponga»): búsquedas automáticas a horas fijas, con fecha de fin y tope diario (sección 9.7). Desde el 02/12/2026 (ADR-0006) también cada X minutos y con rango de fechas. Desde el 06/12/2026 (ADR-0009) solo inicio, fin y cada cuánto, sin topes.
- Cualquier cambio al Monitor de Noticias.

---

## 5. Arquitectura

### 5.1 Vista general

```
┌────────────────────────── Navegador ──────────────────────────┐
│  React + TypeScript + MapLibre GL (globo copiado del monitor)  │
│  Barra de secciones · Panel flotante (buscador, tarjetas,     │
│  filtros, historial) · Globo con marcadores                   │
└───────────────┬──────────────────────────────┬────────────────┘
                │ /api/v1 (JSON)               │ /tiles/*.pmtiles (HTTP Range)
┌───────────────▼──────────────┐   ┌───────────▼────────────────┐
│ nginx (frontend, tiles,      │   │ PMTiles: mapa base y       │
│ proxy a la API, gateway)     │   │ texturas NASA (del monitor)│
└───────────────┬──────────────┘   └────────────────────────────┘
┌───────────────▼──────────────┐   ┌────────────────────────────┐
│ API FastAPI                  │──▶│ Servicio interno           │
│ caso de uso «ubicar»         │GET│  · fuente A                │
│ adaptadores de fuentes       │   │  · fuente B                │
└───────┬───────────────┬──────┘   └────────────────────────────┘
┌───────▼──────────┐ ┌──▼──────────────────────────┐
│ PostgreSQL 16    │ │ Redis                        │
│ usuarios, llaves,│ │ freno de intentos fallidos   │
│ bitácora         │ │ de llave (igual que el       │
└──────────────────┘ │ monitor)                     │
                     └──────────────────────────────┘
```

**Diferencias con el monitor:**

- **No hay worker de Celery.** Una consulta es un solo GET de segundos y se responde en la misma petición. En el monitor, una búsqueda tarda decenas de segundos; aquí no.
- **No hay IA, ni geocodificación, ni PostGIS.** Las coordenadas llegan hechas.
- **Las búsquedas automáticas (F6) usan un reloj dentro de la API** (ADR-0002), no Celery: una tarea de asyncio que nace en el `lifespan` revisa cada minuto qué toca, reserva cada corrida en `automatic_lookup_runs` (llave única: búsqueda y hora programada) y la consulta con `RunLookup` a nombre de quien la creó. Los avisos por correo salen de una bandeja con reintentos (`automatic_notices`) por Composio, con la cuenta conectada del monitor.
- **Redis se queda** porque el freno de intentos fallidos de llave que se copia del monitor guarda ahí sus contadores (ADR-0125 del monitor).

### 5.2 Capas del backend (hexagonal, igual que el monitor)

| Capa | Responsabilidad | Puede depender de |
|---|---|---|
| `domain/` | `LookupQuery`, `Location`, `SourceName`, reglas de validación del identificador y de coordenadas, excepciones de dominio. Sin frameworks. | Nada |
| `application/` | Caso de uso `LocateUseCase` y los puertos (`LocationSourcePort`, `AuditTrailPort`). El acceso y la bitácora se copian del monitor. | `domain` |
| `adapters/` | `adapters/sources/` (cliente HTTP de cada fuente y su traductor), repositorios SQLAlchemy y el freno de intentos en Redis. | `application`, `domain` |
| `api/` | Routers FastAPI, esquemas de entrada y salida y autenticación por llave. | `application` |

**Puerto principal:**

```python
class LocationSourcePort(Protocol):
    """Una fuente del servicio interno, vista desde la aplicación."""

    name: SourceName

    async def locate(self, query: LookupQuery) -> Location | None: ...
```

Como las dos fuentes comparten contrato, se usa **una sola clase de adaptador** que se instancia dos veces, cada una con su URL base y sus credenciales del `.env`. Si algún día una fuente cambia de formato, se le escribe su propio adaptador sin tocar el caso de uso.

### 5.3 Estructura del repositorio

```
localizador/
├── CLAUDE.md
├── README.md                  arranque desde cero
├── CHANGELOG.md
├── Makefile
├── .env.example
├── docs/
│   ├── ESPECIFICACION.md      este documento
│   ├── piezas-del-monitor.md  inventario de lo copiado (ADR-0001)
│   ├── api.md
│   └── adr/
├── backend/
│   ├── app/
│   │   ├── domain/
│   │   ├── application/{ports,use_cases}/
│   │   ├── adapters/{sources,persistence,security}/
│   │   ├── api/v1/
│   │   └── core/              config.py, logging.py
│   ├── alembic/
│   └── tests/fixtures/sources/
├── frontend/
│   └── src/
│       ├── map/               globo copiado + capa de marcadores nueva
│       ├── components/
│       │   ├── ui/            Hud* copiados
│       │   ├── Space/         fondo espacial copiado
│       │   ├── Auth/ Access/  acceso copiado
│       │   └── Lookup/        panel, buscador, tarjeta, historial (nuevo)
│       ├── services/ hooks/ store/ config/ styles/ ui/
├── nginx/
├── geodata/                   mapa base y texturas (los mismos del monitor)
└── scripts/
```

### 5.4 Stack y justificación

Es el mismo stack del monitor, **menos** lo que este módulo no usa. Cualquier cambio a esta tabla requiere un ADR.

| Pieza | Elección | Por qué |
|---|---|---|
| API | FastAPI + Pydantic v2 | Igual que el monitor. Asíncrono para esperar al servicio interno sin bloquear y con OpenAPI automático. |
| ORM y migraciones | SQLAlchemy 2 + Alembic + psycopg 3 | Igual que el monitor. Lo usan los usuarios, las llaves y la bitácora. |
| Base de datos | PostgreSQL 16 (sin PostGIS) | No se hacen consultas espaciales. En la VM vive en el PostgreSQL general de Oráculo, con su propia base, igual que el monitor. |
| Caché y contadores | Redis | Lo necesita el freno de intentos de llave copiado del monitor. |
| HTTP externo | httpx2 (async) + tenacity | Igual que el monitor (su ADR-0010): timeouts, reintentos con backoff y pruebas con `MockTransport`. |
| Frontend | React 18 + TypeScript + Vite | Igual que el monitor, mismas versiones exactas. |
| Globo y mapa | MapLibre GL JS v6 (proyección `globe`) | La pieza que se recicla. |
| Tierra y espacio | Texturas NASA en PMTiles + fondo de estrellas con three.js | Las mismas del monitor. |
| Teselas | PMTiles autoalojados (mapa base Protomaps) | Igual que el monitor; sin servidores de mapas externos. |
| Estado UI | Zustand + TanStack Query | Igual que el monitor. |
| Estilos | Tailwind CSS + `hud.css` y `mando.css` copiados | Homologación visual. |
| Correo (F6) | Composio (`composio>=0.31,<0.32`) | El mismo del monitor (su ADR-0039) y la misma cuenta conectada: los avisos de las búsquedas automáticas sin otra credencial (ADR-0002). |
| Reportes (F7) | Jinja2 + WeasyPrint (Pango del sistema); pypdf solo en pruebas | Igual que el monitor (su ADR-0018), aprobado por Benji el 02/12/2026 (ADR-0005). El HTML interactivo lleva MapLibre dentro y las calles de la zona, que la API baja al armarlo, igual que las del PDF (excepción a «sin servidores de mapas externos», ADR-0005); al abrirse no pide nada. |

**No se incluye:** Celery, PostGIS, trafilatura y LLM. Jinja2 y WeasyPrint entraron el 02/12/2026 para los reportes (ADR-0005).

**Versiones:** se copian exactas de `../monitor-noticias/frontend/package.json` y `backend/pyproject.toml` en la F0. No se actualiza nada por separado: si el monitor sube una versión, se evalúa aquí con su propio commit.

---

## 6. Modelo de datos (PostgreSQL)

Las fechas son `timestamptz` (UTC). Las tablas copiadas conservan las columnas de fecha del monitor (por ejemplo, `auth_settings.updated_at`); las bitácoras (`audit_log` y `lookups`) solo `created_at`, porque una fila no cambia después de escribirse.

**Tablas copiadas del monitor:** `users`, `access_keys` (solo la huella HMAC de cada llave, ADR-0120 del monitor), `auth_settings` y `audit_log` (bitácora de accesos). No se copian sus 44 migraciones: la migración `0001` las crea de una vez en el estado actual del monitor (tomado de su base con `pg_dump --schema-only`), con su seguridad por filas (`app_privileged()`, `app_username()`) y el superusuario `benji`. Lo que depende de noticias (conceptos, envíos) no se crea.

**`lookups`** — bitácora de consultas (nueva)

| Columna | Tipo | Notas |
|---|---|---|
| `id` | bigserial PK | |
| `user_id` | FK → usuarios | índice |
| `source` | text | `a` o `b`; índice |
| `query` | text | El identificador tal como lo escribió el analista |
| `status` | text con CHECK (`found`, `found_without_coordinates`, `not_found`, `invalid`, `source_error`) | índice |
| `result` | jsonb, nulo | La ubicación normalizada que se mostró (**decisión pendiente**, sección 15) |
| `duration_ms` | integer | Cuánto tardó la fuente |
| `via_gateway` | boolean | Si se entró por Oráculo |
| `client_ip` | inet | La IP real del analista (detrás del gateway, de `X-Forwarded-For`) |
| `created_at` | timestamptz | índice (para la paginación por cursor de la bitácora) |

Seguridad por filas de `lookups` (forzada también para el dueño de la tabla): cualquiera que haya entrado **inserta**; cada persona **lee las suyas** (migración `0004`, con `app_user_id()`) y el superusuario y el sistema leen todas; nadie actualiza ni borra (no hay política para eso). Restricciones: `source` y `status` limitados a los valores de la tabla, `query` no vacío y `duration_ms` ≥ 0. Índices: (`user_id`, `id`), (`source`, `id`), (`status`, `id`) y `created_at`.

No hay tabla de ubicaciones: el módulo **no** guarda un catálogo propio. La fuente de verdad es el servicio interno.

---

**Búsquedas automáticas (F6, migración `0005`, ADR-0002)** — cada quien ve y cambia solo las suyas (seguridad por filas con `app_user_id()`); el superusuario y el sistema, todas:

- `automatic_lookups`: `user_id`, `query`, `source`, `note` (nota libre, hasta 80 caracteres), `times smallint[]` (minutos del día, 07:00 = 420), `days smallint[]` (días ISO; vacío = todos), `ends_on date`, `notify_email`, `is_active`, `report_emails text[]` (a qué correos va el reporte en PDF y HTML, hasta 5; migración `0008`), la regla de cada X minutos de la migración `0009` (ADR-0006): `schedule_mode` (`times` u `interval`; por omisión `times`), `interval_start` (minuto del día), `interval_minutes` (10 a 720), `interval_count` (cuántas, hasta 48) o `interval_end` (hora de fin), y `starts_on date` (el «Desde» del rango; vacío = desde que se guarda). En cada X minutos, `times` guarda las horas del día que salen de la regla (hasta 48); la base revisa la regla, que la serie quepa en un día y que `starts_on ≤ ends_on`. Sin índices nuevos: nada filtra por esas columnas. Además, `active_since` (desde cuándo vale su horario: al crearla, cambiarla o prenderla), `created_at`, `updated_at`, `deleted_at` (borrar no quita la historia).
- `automatic_lookup_runs`: una fila por corrida programada: `run_key` única (búsqueda y hora), `slot`, `status` (`running`, el estado de la consulta, `failed`, `missed` o `cancelled`), `lookup_id`, `error`, `started_at`, `finished_at`. Es el candado contra corridas dobles y el historial de la búsqueda.
- `automatic_notices`: los correos por mandar (`pending`, `sending`, `sent`, `failed`), con `idempotency_key` única, `attempts`, `next_attempt_at` y `last_error`. Solo los lee el sistema.
- `lookups.automatic_lookup_id`: de qué búsqueda automática salió la consulta (`null` = a mano).

**Carpetas de casos (F7, migración `0006`, ADR-0003)** — cada quien lee y cambia solo las suyas; el superusuario y el sistema leen todas, pero **nadie cambia las de otro** (ni el superusuario):

- `cases`: `user_id` (el dueño), `name` (1 a 120 caracteres), `notes` (hasta 4000), `status` (`open` o `closed`), `created_at`, `updated_at`, `closed_at` y `deleted_at` (borrar no quita las consultas). Índice (`user_id`, `id`).
- `case_numbers`: `case_id`, `user_id`, `query` (10 dígitos), `label` (hasta 80 caracteres), `added_at` (cuándo se agregó; desde el 04/12/2026 ya no limita qué consultas cuentan) y `automatic_lookup_id` (su seguimiento, si se le puso). Un número va una sola vez por carpeta (índice único `case_id`, `query`) y puede estar en varias (índice `user_id`, `query`).
- `case_lookups`: las consultas que se ligaban a mano con «Agregar a caso» (`case_id`, `lookup_id`, `user_id`, `added_at`; índice por `lookup_id`). **Sin uso desde el 04/12/2026** (ADR-0003, punto 4): el caso trae todas las consultas de cada número y la tabla se queda, sin borrar nada, con lo que se ligó antes.
- `case_shown_numbers` (migración `0011`, ADR-0008): qué números deja **prendidos** cada persona en el mapa de cada carpeta (Benji, 05/12/2026). Una fila por número prendido: `user_id` (quien mira, no la dueña), `case_id`, `case_number_id` (el número por su id; el teléfono no se repite), `watching` (el principal, a lo más uno por persona y carpeta: índice único parcial) y `updated_at`. Llave primaria (`user_id`, `case_number_id`); índices (`user_id`, `case_id`) y (`case_number_id`). La llave foránea es doble, (`case_number_id`, `case_id`) → `case_numbers (id, case_id)` (índice único nuevo), con `ON DELETE CASCADE`: quitar un número de la carpeta lo apaga en la vista de todos. Seguridad por filas: **cada quien lee y escribe solo las suyas**, también el superusuario.

El trayecto no tiene tabla: se arma con `lookups` al pedirlo, con todas las consultas de la dueña con ese número en el periodo que se pide (sección 9.8).

## 7. Contrato con el servicio interno

### 7.1 Lo que se sabe

- Es REST y se consulta con **GET**.
- Hay **dos fuentes** (endpoints) con el mismo contrato.
- La URL base y las credenciales de cada una van en el `.env` del backend.

```
# .env.example (borrador)
SOURCE_A_BASE_URL=          # URL base de la fuente A del servicio interno
SOURCE_A_TOKEN=             # credencial de la fuente A (VERIFICAR: tipo de autenticación)
SOURCE_B_BASE_URL=          # URL base de la fuente B
SOURCE_B_TOKEN=             # credencial de la fuente B
SOURCE_TIMEOUT_SECONDS=10   # VERIFICAR: medir el tiempo real de respuesta
SOURCE_MAX_RETRIES=2        # reintentos solo ante timeout o 5xx, nunca ante 4xx
```

### 7.2 Lo que entrega el adaptador (contrato normalizado)

Es lo único que conoce el resto del sistema. El frontend lo recibe así:

```json
{
  "query": "5550000001",
  "source": "fuente_a",
  "cellId": "10000001",
  "lac": "101",
  "mcc": "334",
  "mnc": "20",
  "imei": "350000000000001",
  "deviceModel": "Apple Inc Apple iPhone 15 (A0000)",
  "lat": 19.432608,
  "lng": -99.133209,
  "radiusM": null,
  "externalUrl": "https://www.google.com/maps?q=19.432608,-99.133209"
}
```

(Valores inventados.)

| Campo | Tipo | Regla |
|---|---|---|
| `query` | string | El número que se consultó, sin espacios al inicio ni al final. |
| `source` | string | `fuente_a` (Telcel) o `fuente_b` (Altán). |
| `cellId` | string \| null | Identificador de la celda (antena). |
| `lac` | string \| null | Código de área de la celda. |
| `mcc` | string \| null | Código de país de la red (334 = México). |
| `mnc` | string \| null | Código de la compañía en ese país. |
| `imei` | string \| null | IMEI del dispositivo. Todo va como **texto** aunque parezca número, para no perder ceros a la izquierda. |
| `deviceModel` | string \| null | Marca y modelo del dispositivo. |
| `lat` | number \| null | Latitud de la **antena** (WGS84, entre −90 y 90). `null` si no hay coordenadas válidas (H4). |
| `lng` | number \| null | Longitud de la antena (entre −180 y 180). Siempre a la par de `lat`. |
| `radiusM` | number \| null | Radio de cobertura en metros (mayor que 0 y hasta 50 km), si la fuente lo envía. Sin coordenadas va en `null`. |
| `externalUrl` | string \| null | Enlace `https://` para abrir el punto fuera de Oráculo. Sin coordenadas va en `null`. |

Los campos salen de una respuesta real de Telcel (Benji, 26/11/2026): `CELLID`, `LAC`, `MCC`, `MNC`, `IMEI`, `MODELO`, `LATITUD`, `LONGITUD`, `GOOGLE_MAPS` (todos como texto) y `NUMERO_OBJETIVO`, que no se copia porque es la propia consulta. Altán usa los mismos nombres pero no trae `IMEI` (queda en `null`) y su `MODELO` viene como «Equipo (sistema)». Ninguna de las dos trae radio: la pantalla usa uno de referencia de 1 km, marcado como tal (sección 9.3). Solo el adaptador conoce los nombres crudos.

**Reglas del adaptador:**

- **Coordenadas.** Si llegan vacías, como texto que no es número, fuera de rango, a medias (solo una de las dos) o exactamente `0, 0`, las dos se convierten en `null` y la consulta queda como `found_without_coordinates`. **Nunca** se convierte un vacío en `0,0` (Benji, 26/11/2026: `0, 0` cuenta como «Sin coordenadas»).
- **`externalUrl`.** Si la fuente no lo trae, el backend lo arma con las coordenadas. Solo se aceptan URLs `https://`, y la pantalla las abre en otra pestaña con `rel="noopener noreferrer"`.
- **Respuesta en la API.** Se agregan `lookupId` (el `id` de la bitácora) y `status` (`found`, `found_without_coordinates` o `not_found`). Si la fuente no conoce el identificador, responde 200 con `status: "not_found"` y los demás campos en `null`.

### 7.3 El servicio real (F3)

Confirmado con Benji el 26/11/2026 (`backend/app/adapters/sources/http_source.py`):

- **Ruta y parámetros.** Un GET por consulta al mismo servidor interno, por `http`. Telcel: `token` y `number`. Altán: `token`, `numero_a_marcar` (siempre el mismo) y `numero_objetivo`. La ruta, el token y el número a marcar van solo en `.env` (`SOURCE_A_*`, `SOURCE_B_*`).
- **Formato crudo.** El de la sección 7.2; todo llega como texto. Altán no trae `IMEI`.
- **«No tengo ese número».** Confirmado el 27/11/2026 con una consulta de diagnóstico autorizada por Benji (un número de Telcel): Altán respondió **HTTP 500** con `{"status": "error", "error_code": "NO_CELL"}` a los 40 s, y Telcel, 200 con los datos a los 55 s. `NO_CELL` se toma como «Fuera de alcance», no como error, en las dos compañías. **VERIFICAR:** si Telcel usa el mismo código. Con cualquier otro error, el log guarda el código HTTP y el `error_code` del servicio (solo si es una palabra corta en mayúsculas), para saber qué pasó sin guardar el número.
- **Autenticación.** El `token` va en la URL. Por eso httpx2 queda en WARNING y los errores no encadenan la excepción original: esa URL nunca llega a un log.
- **Tiempo de respuesta.** Hasta unos 4 minutos en los casos más lentos. La API espera hasta 300 s por compañía (`SOURCE_TIMEOUT_SECONDS`). Un tiempo agotado no se repite (la de Altán hace una llamada); solo se reintenta si no se pudo conectar.
- **Consultas en segundo plano (turnos).** Para no tener una conexión abierta 4 minutos (el navegador solo abre unas 6 por servidor y el gateway de Oráculo corta a los 300 s), cada consulta es un turno: `POST /lookups` responde al momento con su turno, la pantalla pregunta cada 2 s cómo van todos sus turnos con **una sola** petición y puede cancelar cualquiera (sección 8). Los turnos viven en la memoria del proceso de la API (`LookupJobs`), media hora después de terminar; si la API se reinicia, los que estaban en curso se pierden y la pantalla lo avisa. **VERIFICAR antes de producción:** la API corre con un solo proceso de uvicorn; con varios, cada uno tendría sus propios turnos.
- **Automático** (Benji, 27/11/2026: muchas veces no se sabe la compañía). **La pantalla ya no lo usa** (Benji, 27/11/2026, segunda ronda: «de 3 peticiones realmente se están haciendo 6»): la persona elige Telcel o Altán (sección 9.2). La API lo conserva por si se vuelve a necesitar. Sin compañía elegida, se pregunta a Telcel y a Altán a la vez; la primera que trae ubicación gana y la otra se cancela. Si ninguna la trae, es `not_found` sin compañía; si las dos fallan, el error de la primera. **VERIFICAR con Benji:** la consulta de Altán (`volte_replay`) hace una llamada; en automático, todo número se manda también a Altán.
- **Cancelar.** Cancela la tarea de la consulta; cada pregunta en curso queda en la bitácora como `cancelled`.
- **Números de prueba** (Benji, 29/11/2026: ver «la animación y los efectos» sin «gastar créditos reales»; `simulated_source.py`). Con `SOURCE_MODE=http`, los números de `SOURCE_TEST_NUMBERS` no van a la compañía: tras `SOURCE_TEST_DELAY_SECONDS` (30 s; eran 8 s, Benji, 02/12/2026: para que se vea bien la animación del globo con la antena y los satélites) contestan con su respuesta grabada (`backend/tests/fixtures/sources/`, inventada). De fábrica: `5550000001` (Telcel, Zócalo), `5550000004` (Telcel, radio de 850 m), `5550006666` (Telcel, número demo de la presentación: Samsung Galaxy S23, cada consulta en el siguiente de 8 puntos, del Centro a la Escandón), `5550007777` y `5550008888` (Telcel, los otros dos de la carpeta «Demo final», Benji, 03/12/2026: iPhone 15 y Moto G54 5G, cada uno con su recorrido de 8 puntos) y `5560000001` (Altán, Guadalajara); con la otra compañía, «Fuera de alcance», como lo grabado. Quedan en la bitácora y en el historial como cualquier consulta, con su número inventado. **Cualquier otro número es una consulta real, pagada.**
- **Varias a la vez.** Hasta 10 consultas simultáneas por compañía (`SOURCE_MAX_CONCURRENCY`) y 50 turnos en curso por persona. La pantalla no se bloquea: cada consulta tiene su cronómetro (sección 9.2).

Lo que sigue sin confirmarse:

1. **«No encontrado».** ¿Es un 404, un 200 con cuerpo vacío o un 200 con un campo de error? Hoy el adaptador toma como «no encontrado» un 404 o una respuesta sin ninguno de los campos conocidos, y la pantalla dice «Fuera de alcance» con una frase formal.
2. **¿Puede devolver varios resultados** para un mismo identificador? El contrato de arriba asume uno.
3. **Formato válido del identificador.** ¿`REF-` y dígitos? Sirve para validar antes de gastar una consulta.
4. **Límite de consultas** por minuto o simultáneas del lado del servicio.
5. **Red:** ¿se llega por ZeroTier, por la red de la oficina o por las dos? Esto importa para la VM.

---

## 8. API REST (`/api/v1`)

| Método y ruta | Qué hace |
|---|---|
| `GET /health` | Salud: base, Redis y alcance de cada fuente (sin consultar un identificador). Responde `auth_mode`, igual que el monitor. |
| `GET /app-config` | Configuración de la pantalla: fuentes activas, `via_gateway` y URL de regreso a Oráculo. |
| `GET /auth/me` | Quién soy (copiado del monitor). |
| `POST /lookups` | Pide una consulta. Cuerpo: `{"query": "5550000001", "source": "fuente_a"}`; `source` es obligatoria (`fuente_a` o `fuente_b`): no se pregunta a las dos compañías a la vez (ADR-0011). Responde **202** al momento con el turno (`jobId`, `state`, `query`, `source`, `elapsedMs`, `result`, `error`). Número inválido: 422; más de `LOOKUP_MAX_PER_MINUTE` por minuto o más de 50 en curso: 429. |
| `GET /lookups?ids=<turno>,<turno>` | Cómo van hasta 100 turnos propios a la vez (los de otra persona o los olvidados no vienen). `state`: `running`, `done` (con `result`, la ubicación de la sección 7.2 con `lookupId` y `status`), `failed` (con `error`) o `cancelled`. |
| `DELETE /lookups/{jobId}` | Cancela un turno propio en curso. Si no existe o es de otra persona: 404. |
| `POST /lookups/history` con `{located, digits, before, limit}` | Todas las consultas **propias** (Benji, 29/11/2026), de la más nueva a la más vieja, de 50 en 50 (hasta 200), paginadas por cursor (`before` = `nextBefore` de la página anterior). Es POST porque `digits` (el buscador) es parte de un número: va en el cuerpo, como el número al consultar. `digits`: solo cuentan los dígitos, hasta 10; encuentra los números que los contienen (también a través de guiones); `null` = sin buscador; más de 10 es un 422 con un mensaje claro.|false>&before=<id>&limit=<n>` | Todas las consultas **propias** (Benji, 29/11/2026), de la más nueva a la más vieja, de 50 en 50 (hasta 200), paginadas por cursor (`before` = `nextBefore` de la página anterior). Cada una con `lookupId`, `status` (`found`, `found_without_coordinates`, `not_found`, `source_error`, `cancelled`), `query`, `source`, `receivedAt`, `elapsedMs` y la ubicación de la sección 7.2. `located=true`: solo las que trajeron punto. La persona sale de la sesión, nunca de un parámetro: ni el superusuario ve aquí las de otros. `Cache-Control: no-store`. |
| `POST /access/lookups` con `{userId, statuses, source, dateFrom, dateTo, digits, origin, purpose, before, limit}` | Las consultas de **todas las personas**, solo superusuario (403 a los demás); es la bitácora de H6 (Benji, 01/12/2026: «los superusuarios podemos ver a todos los usuarios y todo su historial de búsquedas con filtrador»). De la más nueva a la más vieja, de 50 en 50 (hasta 200), por cursor (`before` = `nextBefore`). Cada una como en `/lookups/history` más `userId`, `username`, `displayName` y `viaGateway`. Filtros, todos opcionales: persona, estados (vacío = todos), compañía, días `dateFrom`–`dateTo` (inclusive, en hora de la Ciudad de México, hasta 366 días), `digits` (como el buscador del historial) y `origin` (`manual` o `automatic`). La primera página trae `summary`: por persona, `total`, `found`, `withoutCoordinates`, `notFound`, `errors`, `cancelled`, `automatic`, `successRate` (`found / total`) y `lastAt`. La primera página también deja en `audit_log` quién revisó, desde qué IP y con qué filtros (`team_lookups.viewed`, o `team_lookups.exported` con `purpose: "export"`). Es POST porque `digits` es parte de un número. `Cache-Control: no-store`. |
| `GET /automatic-lookups` | Las búsquedas automáticas propias (F6) con `dailyRuns` (solo informa; desde la 0012 ya no hay `dailyLimit`). Cada una: `id`, `query`, `source`, `note`, `mode` (`every`; en las de antes, `times` o `interval`), `every` (`startsAt`, `endsAt`, `everyMinutes`, `total`; `null` en las de antes), `times` («HH:MM»; en cada X minutos, las que salen de la regla), `interval` (`start`, `everyMinutes`, `count`, `until`, `last`, `crossesMidnight`; `null` en horas fijas), `days`, `startsOn`, `endsOn`, `notifyEmail`, `isActive`, `expired`, `runsPerDay`, `totalRuns` (lo que falta hasta la fecha de fin), `upcoming` (las 3 siguientes) y `lastRun`. |
| `POST /automatic-lookups` | Crea una (201). Cuerpo: `{query, source, note, mode, times, interval, every, days, startsOn, endsOn, notifyEmail, isActive, reportEmails}`; sin `mode` es `times`. Desde, hasta y cada cuánto (ADR-0009): `mode: "every"` y `every: {startsAt, endsAt, everyMinutes}` (fecha y hora de la Ciudad de México, sin zona; al menos cada minuto, el fin no antes del inicio, sin topes). En cada X minutos: `interval: {start, everyMinutes, count}` o `{start, everyMinutes, until}` y `times` se ignora. Si no cumple las reglas (sección 9.7): 422 `invalid_schedule` con `details.problemas[{campo, mensaje}]`. |
| `PUT /automatic-lookups/{id}` · `DELETE /automatic-lookups/{id}` | Cambia (también pausar: `isActive=false`) o borra (204) una propia. De otra persona o inexistente: 404. |
| `GET /automatic-lookups/{id}/runs` | Sus últimas 50 corridas: hora programada, estado y `lookupId`. |
| `GET /cases` · `POST /cases` | Las carpetas que ve la persona (las suyas; el superusuario, todas, con `own` y `ownerName`), en `items`, o crea una (201) con `{name, notes}`. Cada una: `id`, `name`, `notes`, `status`, `own`, `owner`, `ownerName`, `createdAt`, `updatedAt`, `closedAt` y `numbers`. Si no cumple las reglas: 422 `invalid_case` con `details.problemas[{campo, mensaje}]`. |
| `GET /cases/{id}` · `PUT /cases/{id}` · `DELETE /cases/{id}` | Una carpeta con sus números (`entries`: `query`, `label`, `addedAt`, `geos`, `firstAt`, `lastAt` y `follow`; `geos` son sus consultas con coordenadas de todo el historial de la dueña, sin las canceladas, y `firstAt` y `lastAt` la primera y la última, `null` sin geos), la cambia (`{name, notes, status}`; cerrar y reabrir es `status`) o la borra (204). `follow` es `null` si su búsqueda automática se eliminó; una pausada sale con `isActive: false`. Ajena para cambiar: 403 `case_forbidden`; inexistente o ajena sin ser superusuario: 404 `case_not_found`. |
| `POST /cases/{id}/numbers` · `POST /cases/{id}/numbers/remove` | Agrega un número (`{query, label}`) o lo quita (`{query}`). Desde el 04/12/2026 ya no se ligan consultas: `lookupId`, `lookupIds`, `linkAll` y `located` se ignoran si llegan. El número va en el cuerpo. Carpeta cerrada: 409 `case_closed`. Deja `case.number_added` o `case.number_removed` en la bitácora, con el número tapado. |
| `POST /cases/{id}/history/numbers` | El desplegable de «Agregar número» (Benji, 02/12/2026): `{prefix, located}` (de 2 a 10 dígitos; acepta espacios, guiones y +52). Responde en `items` hasta 8 números del historial **propio** que empiezan así, del consultado más recientemente: `query`, `lookups`, `located`, `lastAt` e `inCase` (si ya está en la carpeta). Con `located: true` solo salen los que tienen alguna consulta con coordenadas; con `false`, alguna sin ellas; sin él, todos (las cuentas son siempre de todas sus consultas). Ni el superusuario ve aquí números de otras personas. Carpeta ajena: 403. No cambia nada ni va a la bitácora. |
| `POST /cases/{id}/history/lookups` | **Se quitó el 04/12/2026** (ya no se ligan consultas a mano): responde 404. |
| `PATCH /cases/{id}/numbers` | «Editar» un número (Benji, 04/12/2026): `{query, label}` cambia su etiqueta (hasta 80 caracteres; vacía la quita). El número va en el cuerpo. Solo la dueña y con la carpeta abierta (403 / 409); número que no está: 404. Deja `case.number_renamed` con el número tapado y la etiqueta. |
| `POST /cases/{id}/track` | El trayecto de un número de la carpeta (Benji, 04/12/2026): `{query, fromDate, toDate}`, con las fechas como días de la Ciudad de México (`AAAA-MM-DD`, los dos inclusive: entra hasta las 23:59:59 de `toDate`); `null` u omitida es sin límite de ese lado. `fromDate` después de `toDate`: 422 `invalid_case` con `campo: toDate`. Son todas las consultas de la dueña con ese número en el periodo (antes o después de agregarlo, también las automáticas, sin las canceladas): las 500 más recientes, de la más vieja a la más nueva (`lookupId`, `at`, `source`, `status`, `lat`, `lng`, `radiusM`, `cellId`, `imei`, `deviceModel`, `automatic`). Responde además `fromDate`, `toDate`, `truncated` (si había más de 500), cuántos traen punto (`located`), la distancia entre antenas (`distanceM`), `startedAt`, `endedAt` y la velocidad media estimada (`averageKmh`). No cambia nada. |
| `POST /cases/{id}/follow` | «Seguir» un número de la carpeta (201) con el mismo cuerpo que `POST /automatic-lookups` (Benji, 04/12/2026: la misma ventana que «Automáticas»): `{query, source, note, mode, times, interval, days, startsOn, endsOn, notifyEmail, reportEmails}`; sin nota lleva «Caso: <nombre>» y siempre queda prendida. Crea la búsqueda automática (F6) y la anota en la carpeta; responde `{case, automatic}`. Mismas reglas y tope que la F6: 422 `invalid_schedule` con su campo. Si el número ya tiene un seguimiento prendido: 422 `invalid_case`. Deja `case.follow_started`. |
| `GET /cases/{id}/view` · `PUT /cases/{id}/view` | Los números que **quien pide** dejó prendidos en el mapa de la carpeta y su principal (Benji, 05/12/2026; ADR-0008): `{shown, watching}`. `GET` responde los prendidos que siguen en la carpeta, del más reciente al más viejo; `shown: []` es «nunca se guardó» (la pantalla prende solo el principal). `PUT` con `{shown, watching}` (hasta 100 números; acepta espacios, guiones y +52; el principal siempre cuenta como prendido) reemplaza la vista y responde cómo quedó; los números que no están en la carpeta se ignoran. Es de cada persona: el superusuario guarda la suya en las carpetas ajenas sin cambiar la de la dueña; vale con la carpeta cerrada. Los números van en el cuerpo. No va a la bitácora ni deja aviso de cambio. Número inválido: 422 `invalid_case` con `campo: shown` o `watching`; carpeta inexistente o que no ve: 404. |
| `POST /reports/case` | Reporte de una carpeta (ADR-0005): `{caseId, format, fromDate, toDate, coincidenceM, colors}`, con `format` `pdf` o `html`. El periodo es como el del trayecto (sin él, todo el historial) y `coincidenceM` es el radio de las «Coincidencias», de 100 a 5000 m (500 si no se manda; fuera de eso, 422 `invalid_case` con `campo: coincidenceM`). `colors` (opcional) trae el color de cada número que se cambió en la pantalla, `{"5550000002": "#c06a52"}`: el reporte lo pinta igual (Benji, 05/12/2026); los demás van con el de fábrica, por su orden de alta en la carpeta (el primero que entró, el primer color), como en «Casos». Un color que no sea `#rrggbb` es un 422 `invalid_case` con `campo: colors`. Responde el archivo (`Content-Disposition: attachment`, `no-store`). Solo las carpetas que la persona ve (las suyas; el superusuario, todas): si no, 404 `case_not_found`. Deja `report.case_generated` en `audit_log`, con el periodo (`desde`, `hasta`) y el radio (`radio_m`). |
| `POST /reports/lookup` | Reporte de una consulta propia del historial: `{lookupId, format}`. Ajena o inexistente: 404 `lookup_not_found`. Deja `report.lookup_generated` en `audit_log`. |
| `/access/*` | Usuarios y llaves (copiado del monitor). |

**¿Por qué `POST` y no `GET` hacia nuestra API?** El identificador puede ser sensible. Si viaja en la URL, queda en los logs de nginx, en los del gateway de Oráculo y en el historial del navegador. En el cuerpo solo llega a la bitácora, que es donde debe quedar. En la URL solo viaja el turno: 32 caracteres al azar que no dicen nada del número. **Hacia el servicio interno sí es GET**, porque ese contrato ya existe y no lo controlamos.

**Errores** (mismo formato que el monitor):

| Caso | Código | `error` |
|---|---|---|
| Identificador vacío o con formato inválido | 422 | `invalid_query` |
| La fuente no lo conoce | 404 | `not_found` |
| La fuente no respondió o respondió 5xx | 502 | `source_unavailable` |
| La fuente rechazó nuestras credenciales | 502 | `source_auth_failed` (el analista ve «Problema de configuración, avisa al administrador») |
| Sin llave o llave inválida | 401 | `auth_required` |

---

## 9. Frontend

### 9.1 Layout

```
┌───┬────────────────────────────────────────────────────────────┐
│ ▣ │ ┌──────────────────┐                                       │
│ ▣ │ │ Panel flotante   │                                       │
│ ▣ │ │ ───────────────  │                                       │
│   │ │ Fuente  [A | B]  │              GLOBO                    │
│ H │ │ [REF-1001  ][⏎]  │                                       │
│ u │ │ ───────────────  │                ◉ marcador             │
│ d │ │ Tarjeta          │                                       │
│ D │ │ ───────────────  │                                       │
│ o │ │ Filtros          │                                       │
│ c │ │ Consultas        │                                       │
│ k │ │ recientes        │                                       │
│   │ └──────────────────┘                                       │
│ ⏻ │                                                            │
└───┴────────────────────────────────────────────────────────────┘
```

- **Barra de secciones (izquierda):** el `HudDock` del monitor: misma barra vertical, mismos íconos y «Salir» a Oráculo al final. Secciones «Localizar» y «Accesos» (esta última solo para superusuario) y, debajo, el botón «Historial» con un globito que cuenta los resultados que llegaron en la pestaña (Benji, 27/11/2026: el historial «tiene que estar en el panel izquierdo»; única adaptación del dock, anotada en `docs/piezas-del-monitor.md`). Desde «Accesos», «Historial» lleva primero a «Localizar».
- **Panel flotante:** pegado a la barra y hecho con `HudPanel`, con la estética oscura y los acentos cian de `hud.css` / `mando.css`. En pantallas angostas se pliega igual que los paneles del monitor.
- **Globo:** ocupa el resto de la pantalla, con el fondo espacial y la rotación lenta del monitor.
- **En el celular** el diseño es otro, pensado para el teléfono y no encogido (sección 9.6).

### 9.2 Panel: buscador

- **Compañía: `[Telcel | Altán]`** (Benji, 27/11/2026, segunda ronda: preguntar a las dos «sobresatura el sistema», porque cada número eran dos consultas). El selector del monitor (`HudSegmented`), sin opción «las dos». Vale para toda la lista pegada. Empieza en la última que se usó (se recuerda en el navegador; es una preferencia, no un dato); la primera vez, Telcel. «Reintentar» y «Consultar de nuevo» van a la compañía de la consulta original.
- **Números:** uno o varios. Se escribe uno o se pega una lista (uno por renglón, o separados por coma, punto y coma o tabulador); cada uno acepta espacios, guiones y +52. Debajo dice cuántos son válidos, cuáles no se entendieron y cuántos ya están en curso. El botón dice «Buscar» o «Buscar 3 números» (en el celular, «Buscar» con el 3 en un círculo). Enter busca; Shift+Enter agrega un renglón.
- **Confirmar antes de buscar** (Benji, 29/11/2026: «siempre se tiene que confirmar. ¿Estás seguro que el número es tal?»): «Buscar», «Consultar de nuevo» del historial y «Reintentar» abren la ventana «Confirmar búsqueda» (la del monitor, `Deliveries/Modal`) con «¿Estás seguro de que el número es 55 5000 0001?» (con una lista, «¿Estás seguro de buscar estos 3 números?» y cuáles, hasta 8) y la compañía. «Confirmar» queda enfocado (Enter confirma); «Cancelar», Esc o un clic afuera la cierran sin consultar y lo escrito se queda en el campo.
- **«Pegar»:** con el campo vacío, un botón dentro del campo trae lo copiado (un número de un mensaje, por ejemplo). Solo si el navegador lo permite (https o localhost).
- **Atajo:** en la computadora, la tecla `/` lleva al campo desde cualquier parte de la pantalla (no si se está escribiendo en otro campo). Debajo del campo vacío se ve «[/] para escribir un número».
- **Varias a la vez** (Benji, 26 y 27/11/2026: una consulta tarda hasta unos 4 minutos):
  - al buscar, los números pasan a «Consultas en curso» con un cronómetro, y el campo se vacía para agregar más mientras tanto;
  - entra a la lista deslizándose; lleva un anillo que se llena en 4 minutos (en ámbar si pasa de ahí) y lo que está pasando: «Preguntando a Telcel…» (o a Altán; con varias en curso a las dos compañías, «Preguntando a Telcel y Altán…»); desde el minuto, «Sigue buscando: puede tardar hasta 4 minutos.»; pasados los 4, «Está tardando más de lo normal…»;
  - el título de la pestaña las cuenta: «(2) Localizador»;
  - los que ya se están consultando se saltan;
  - cada una tiene su botón para cancelarla y, con dos o más, «Cancelar todas»;
  - al responder con datos sale de la lista y pasa al historial (sección 9.4) y a la tarjeta («Respondió en 3:42»).
- **Al llegar cada respuesta:** el teléfono vibra un instante si se encontró la ubicación (no con «Reducir movimiento»). Si la pestaña está en segundo plano y la persona dio permiso (se pide al buscar por primera vez), sale un aviso del navegador: «Ubicación encontrada» o «Consulta terminada», con el número tapado (`55 •••• 5678`), porque el aviso puede verse en la pantalla bloqueada.
- **Sin datos o con error:** se queda en la lista como aviso, que entra con una sacudida breve, con el tiempo que tardó y «Reintentar», hasta que la persona lo quita (con dos o más, «Quitar avisos»):
  - «Fuera de alcance. La compañía no proporcionó la ubicación de este número. El equipo puede estar apagado, sin señal o fuera del área de cobertura.»;
  - (con una consulta automática de la API: «Fuera de alcance. Ni Telcel ni Altán proporcionaron la ubicación…»; la pantalla ya no las pide);
  - «Error en la consulta.» con el mensaje de la API;
  - si el servidor ya no conoce el turno (se reinició): «Se perdió el seguimiento de esta consulta…».
- Si el servidor no acepta la consulta (por ejemplo, el tope por minuto), el mensaje sale debajo del formulario.
- Si la sesión se vacía mientras se espera (cambia la persona), las respuestas se descartan y los turnos que se estaban pidiendo no se anotan.

### 9.3 Panel: tarjeta de detalle

| Renglón | Contenido |
|---|---|
| Título | `query` como número (`55 5000 0001`) y, debajo, la compañía que respondió, cuánto tardó y a qué hora se consultó (hora de la Ciudad de México) |
| Para salir a buscar | Con coordenadas: «Cómo llegar» (la ruta en Google Maps hasta la antena), «Compartir» (el menú del teléfono, con la ficha en texto; solo si el navegador lo tiene) y «¿A qué distancia estoy?», que pide la ubicación del teléfono y dice «a 3.2 km, al noreste». La ubicación propia no sale del teléfono. Las tres solo existen en https o en localhost |
| **Ubicación de la antena** | Coordenadas (`lat`, `lng` con 5 decimales; «Sin coordenadas» si son nulas) y radio (`≈ 850 m`, o `≈ 1 km (referencia)` si la fuente no lo envía). **«Radio de búsqueda»** (Benji, 27/11/2026: «ajustar el radio… 1 kilómetro, 2 kilómetros, 3… con una barrita»): una barrita de 0.5 a 5 km en pasos de 0.5 km, que empieza en el radio de la compañía o en el de referencia. Al moverla, la zona del globo se estira suave y la cámara se aleja o acerca para que siga cabiendo; el radio dice `≈ 3 km (ajustado)`, también en «Copiar ficha» y en «Copiar resultados». «Restablecer» vuelve al de la compañía. Es por resultado (una zona puede ser urbana y otra rural) y vive solo en la memoria de la pestaña. «Copiar coordenadas» copia solo `lat, lng`. Si el mismo número ya se había consultado con punto en la sesión: «Se movió 345 m desde la N.º 1» o «Mismo punto que la N.º 1» (menos de 15 m) |
| **Más datos** (cerrado de entrada, para que la ficha no se sature; abierto si se eligió en el historial) | **Red:** compañía, `mcc-mnc` (`334-20`), `lac`, `cellId` y «Sitio · sector» (`101610 · 4`): en LTE el Cell ID es sitio × 256 + sector (3GPP TS 36.413), dato del plan de precisión (`docs/plan-precision.md`); no sale con un Cell ID de 2G/3G. **Dispositivo:** `deviceModel` e `imei` |
| Acciones | «Abrir en Google Maps» → `externalUrl`, en otra pestaña; «Copiar ficha» copia todos los datos en texto (`copyText` del monitor) para un informe, también los de «Más datos» |

Los datos van como `HudChip` donde el monitor usa chips, y la tipografía es la del monitor.

### 9.4 Historial y filtros

- **Dónde:** en la computadora, **fijo a la izquierda y abierto de entrada** (Benji, 29/11/2026: «un historial ya abierto a la izquierda de manera fija y que tú lo puedas ocultar»), pegado a la barra de secciones; el panel de la consulta va a su derecha. «×» lo oculta; «Historial» de la barra de secciones (o el botón del panel con el ícono del historial y cuántos resultados han llegado en la pestaña, «Historial (N)» para el lector de pantalla) lo vuelve a abrir. Esc ya no lo cierra: borra el buscador. Con menos de 1200 px de ancho no caben panel, historial y globo lado a lado (al globo le quedaban ~170 px a 986 px), así que el historial sale en lugar del panel y se cierra al elegir una consulta, para ver su ficha. Abierto o cerrado se recuerda en el navegador (es una preferencia, no un dato). En el celular va en la hoja de abajo, con renglones para el dedo (sección 9.6).
- **Una sola lista, en orden cronológico** (Benji, 29/11/2026: «permitas ver el historial de todas mis búsquedas»; luego, sin «Esta sesión | Todas»: «de arriba la más reciente y abajo la más antigua»). Son todas las consultas propias guardadas en el servidor (`POST /lookups/history`), también las de otros días:
  - de la más nueva a la más vieja, agrupadas por día («Hoy», «Ayer», la fecha, en hora de la Ciudad de México), de 50 en 50 con «Cargar más»;
  - cada una con la hora, el número, la compañía, cómo terminó y cuánto tardó. Cómo terminó va en una palabra y solo en verde o rojo (Benji, 29/11/2026: «solamente sean verde y rojo» y «solamente pon exitoso y error»): «Exitoso» (verde) si trajo ubicación; «Error» (rojo) si no, con el porqué al pasar el ratón («Fuera de alcance», «Sin coordenadas» o «Error en la consulta»); «Cancelada» (rojo) si la quitó la persona. El punto junto a la compañía lleva el mismo color (antes era el de la compañía, azul o morado);
  - «Consultar de nuevo» (↻) en cada una: la pide otra vez a la misma compañía y pasa a «Consultas en curso». En la computadora aparece al pasar el ratón por el renglón (o al llegar con el teclado); en el celular y en pantallas sin ratón (tableta) siempre se ve;
  - lo que termina en la pestaña (con o sin datos, con error o cancelado) entra arriba en cuanto el servidor lo guarda, sin cerrar ni abrir el historial, y se ilumina un momento; también se vuelve a pedir cada vez que se abre;
  - cada quien ve solo las suyas, también el superusuario;
  - si al actualizarse falla (por ejemplo, mientras se reinicia el servidor), se queda la lista que ya estaba con «No se pudo actualizar el historial.» y «Reintentar»; si falla al abrirlo, «No se pudieron cargar tus consultas.».
- **Ya no se agrupa por número** (antes: el número con sus consultas debajo). Cuánto se movió el punto entre dos consultas del mismo número («Se movió 345 m desde la N.º 1» o «Mismo punto…») sigue en la ficha.
- **Solo se ve lo elegido** (Benji, 29/11/2026: «solamente te dé las animaciones… de la búsqueda que esté seleccionada»): el panel muestra solo las fichas de lo elegido y el globo dibuja solo sus zonas.
  - Al tocar una consulta con datos se ve solo esa, **sin volver a consultar**: el panel se abre si estaba oculto, su ficha sale con «Más datos» abierto y el globo vuela al punto. Entra a la sesión con su número de orden (1, 2, 3…, el de su punto en el globo). Las que no trajeron datos no se abren.
  - Cada consulta con datos tiene una **casilla** para verla junto con otras: sus fichas salen una debajo de otra, cada una con su barrita del radio, y en el globo sus zonas con su radar, en paralelo. Al marcar una casilla, la cámara se acerca a la zona de ese número (las demás siguen a la vista); al quitarla, encuadra las que quedan; «Ver todos en el mapa» las encuadra juntas. Con varias, la cámara ya no sigue a una sola barrita: la zona crece en su lugar.
  - **Tocar el número de una zona en el globo** (Benji, 29/11/2026: «yo selecciono el número 1 y pues me tiene que acercar automáticamente y enfocarlo, tanto en celular como en computadora»): la cámara vuela a esa zona y queda como la principal, sin quitar las demás. Ya de cerca, la cámara nunca se aleja (Benji: «se debería quedar con el zoom cuando selecciono el número»): si la antena ya está al centro se acerca más; si no, se centra en ella con el mismo zoom. Al elegir otra zona cercana (a menos de una pantalla), la cámara se desliza directo en lugar de volar en arco, que primero se alejaba. Se toca en un cuadro de 44 px alrededor del punto (para el dedo); con ratón sale la manita.
  - **Estados, municipios y localidades, como en el monitor** (Benji, 29/11/2026: «cuando seleccionas un estado o pasas el mouse encima, te dicen dónde estás parado»): con el ratón encima, la región se resalta y un letrero dice su nombre y su clave (el mismo del monitor). Al tocarla, el globo deja de girar, la región queda marcada y la cámara vuela a encuadrarla, con el zoom máximo y la inclinación de su nivel (los del monitor). En el celular no hay «encima»: el nombre sale al tocar y se va a los 2.5 s. Los números de las zonas mandan sobre las regiones. El monitor saca el encuadre de su API de regiones; aquí no hay, así que se arma con los pedazos de la región que ya cargó el mapa (si falta una parte por cargar, encuadra lo que se ve).
  - La «×» de una ficha la quita de la vista (y su zona del globo); con varias, «Quitar todas».
  - Al pasar el ratón por una consulta que ya se abrió en la pestaña, su zona se asoma en el globo (y no se queda si el renglón desaparece con el ratón encima).
  - Una búsqueda nueva empieza sin nada a la vista: ya no se queda abajo la ficha de la anterior.
- Conforme llega cada resultado de la tanda, su ficha sale y el globo vuela a él (sección 9.5); al terminar una tanda con dos o más puntos, la cámara los encuadra. Si la persona elige algo en el historial mientras tanto, manda ella: lo que llegue después entra al historial sin cambiar lo que se ve.
- Arriba de la lista, sobre lo que la lista muestra (con el buscador y el filtro):
  - «Ver todos en el mapa» (con dos o más puntos): los muestra y los encuadra juntos, hasta 50 (el tope de la sesión). Las que aún no tienen número de orden lo reciben de la más vieja a la más nueva; las que ya se abrieron conservan el suyo (el de su punto en el globo);
  - «Copiar resultados»: la tabla de las que trajeron datos (todos los campos de la tarjeta, con fecha y hora, de la más vieja a la más nueva) separada por tabuladores, para pegarla en una hoja de cálculo o un informe. El N.º va vacío en las que no se han abierto en la pestaña.
  - Con **dos o más casillas marcadas**, los dos botones actúan solo sobre las marcadas y lo dicen: «Ver seleccionados en el mapa (3)» (cuenta las que tienen punto) y «Copiar seleccionados (3)». Sin casillas, o con una sola (la del renglón que se tocó), actúan sobre toda la lista (Benji, 29/11/2026: «si no tengo nada seleccionado, se selecciona todo por defecto»). Al terminar una tanda, lo que llegó queda marcado, así que actúan sobre esa tanda.
- **Filtros** (sobre el historial, no sobre el servicio). Hecho (Benji, 29/11/2026: «un recuadro de búsqueda para que el usuario pueda escribir el número»): un buscador siempre visible arriba de la lista, en la computadora y en el celular. Solo cuentan los dígitos («55 12» encuentra 5512…; «+52» se ignora). Pregunta al servidor, así que encuentra también lo que aún no se ha cargado, sin importar cuántas consultas haya. Además, el interruptor «Solo con ubicación» deja ver solo las que trajeron punto. **VERIFICAR con Benji** si quiere más; la propuesta es:
  - por fuente;
  - por resultado (con ubicación, sin coordenadas).
- **Límite de la sesión:** la pestaña guarda en memoria hasta 50 resultados abiertos (los que llegaron o se abrieron del historial), con su número de orden; se van primero los más viejos, pero nunca uno que se esté viendo (si no, su ficha y su zona desaparecerían con la casilla marcada). Es una propuesta: caben de sobra en memoria.
- **Nada en el navegador:** la sesión se pierde al recargar o cerrar la pestaña, a propósito (sección 8 de `CLAUDE.md`). El historial tampoco se guarda en el navegador: se pide al servidor cada vez y se borra al cambiar de persona.

### 9.5 Globo

- **Vuelo:** `map/flight.ts` del monitor (el mismo vuelo que lleva el globo a una noticia), con el encuadre de `map/framing.ts`.
- **A dónde va la cámara** (`store/globe.ts`): `target` (`lng`, `lat`, `label`, `radiusM`, `radiusIsReference`) para volar a una antena, o `frameRequest` (varios `[lng, lat]`) para encuadrar varias.
- **Antenas y zonas (F4, `map/targetLayer.ts`):** solo los resultados que se ven (los elegidos, sección 9.4) quedan en el globo, cada uno con su radar, en paralelo; el que está bajo el ratón en el historial se asoma:
  - un punto en la antena con el número de orden adentro y, alrededor, un círculo semitransparente con el radio de cobertura, medido en metros sobre la Tierra: el dispositivo está dentro, no en el punto. Borde continuo si el radio es de la compañía; punteado si es el de referencia (1 km);
  - el color dice la compañía: cian de Oráculo para Telcel, ámbar para Altán;
  - varios números en la misma antena son un solo punto con todos sus números («1·4»);
  - **cada resultado llega plano y se levanta al aterrizar la cámara en él** (Benji, 27/11/2026: animaciones «más puntuales para cada cosa», `map/targetMotion.ts`): el muro sube del piso con un pequeño rebote, la columna sale disparada un instante después, dos ondas se abren desde la antena y, ya completa, empieza el haz del radar. Solo se levanta si se ve (a zoom 8 o más y dentro de la pantalla); si no, espera a que la cámara pase por ahí. Los que ya estaban se dibujan completos. Con «Menos movimiento», todo aparece de una vez;
  - **en 3D** (Benji, 27/11/2026: el círculo plano «se me hace muy básico»), con capas `fill-extrusion` de MapLibre, sin dependencias: un muro de luz bajo en el borde de la zona (9 % del radio de alto), una columna de luz que sale de la antena (70 % del radio) con un resplandor alrededor, y anillos de distancia a un tercio y dos tercios del radio. Las medidas son proporción del radio. La zona elegida es más alta que las demás y sobre ella gira el haz de un radar, a la velocidad del de la cúpula (no con «Menos movimiento»). Al volar a una antena la cámara se inclina 55° (el monitor usa 45° para una nota) para que se lea el relieve.
- **Satélites de la pantalla inicial** (Benji, 03/12/2026: «agrégale el efecto de unos satélites normales volando alrededor de la Tierra de manera casual… color negro… solo para la ventana de inicio»): con la pestaña a la vista, sin búsqueda en curso y sin resultados en la sesión, veinticuatro satélites de silueta clásica (cuerpo y dos paneles solares), en grafito casi negro con un filo gris tenue, dan vueltas a toda la Tierra en órbitas distintas (inclinación, altura y velocidad; una vuelta cada 3 a 4.7 minutos). Van pegados al planeta: siguen al globo cuando gira o lo arrastran, y se esconden detrás del limbo. Al empezar una búsqueda se desvanecen (0.8 s) y queda la animación de la búsqueda; no regresan mientras haya resultados. Al acercar la cámara (menos de 1.35 radios del centro de la Tierra) se apagan. Con «Menos movimiento» quedan quietos. Capa propia de MapLibre (map/idleSatellites.ts), sin antenas ni haces.
- **Mientras se busca** (Benji, 29/11/2026: «a nivel global… unos destellos… de todo el mundo y que el mundo estuviera girando a una velocidad algo rápida»): la cámara se aleja un poco de la vista de globo (0.1 de zoom; era 0.45, Benji la quiso más cerca dos veces el 29/11/2026, también en el celular, en la misma proporción) y la Tierra gira rápido (15°/s). Si el globo ya estaba de lejos, se aleja en 0.9 s mientras ya gira a esa velocidad, sin frenar ni volver a arrancar (Benji, 29/11/2026: «se traba un poquito… que sea casi instantáneo o más natural»); viendo una zona de cerca, vuela como antes dentro de la esfera de radar «Todo el mundo» del monitor (`map/radar/shell.ts`, sin cambios), con un ping por resultado de la tanda. Por todo el planeta, cerca de ciudades grandes, se encienden y apagan destellos (`map/scanSparkles.ts`). Cada resultado con punto suelta un destello grande en su lugar al llegar, antes de que la cámara vuele a él. Al terminar, la esfera destella y se disuelve. Antes era la cúpula sobre México (`map/radar/dome.ts`, que queda copiada sin uso salvo su velocidad del haz).
- **Ondas de «gota de agua»** (`map/ripples.ts`): sobre cada zona que se ve cae una gota cada 3.6 s, con un destello en la antena y tres ondas que se abren hasta el borde, rápidas al salir y lentas al llegar, y se apagan al crecer. Cada zona lleva su propio compás. La zona, el muro y el haz son más tenues que antes (Benji: «más tenue»).
- **Distancia entre zonas** (idea propia, `map/zoneLinks.ts`): con dos o más a la vista, una línea punteada une sus antenas en el orden de la consulta (hasta 4), por el camino más corto sobre la Tierra, con la distancia en medio («12.4 km») y una chispa que la recorre. Con «Menos movimiento», sin chispa.
- **La zona bajo el ratón late** (idea propia): con el ratón sobre la ficha o la consulta del historial de una zona que se ve, esa zona suelta un destello.
- **Conforme llega cada resultado** (Benji, 27/11/2026: «conforme se vaya terminando un número, se vaya haciendo el acercamiento»), aunque otros sigan en curso, el globo vuela a él con el zoom que deja ver toda la zona junto al panel (`hooks/arrivals.ts`). Los vuelos van en fila, uno cada 4.5 s (el vuelo y un par de segundos para ver dónde cayó), para no brincar entre dos que llegan casi juntos; si llegan varios en la misma respuesta, los encuadra juntos. Si la persona elige un resultado, manda ella: lo que llegue después en esa tanda ya no mueve la cámara. Con «Menos movimiento» no hay espera.
- **Al terminar una tanda:** con dos o más puntos, al final de la fila la cámara los encuadra todos.
- **Sin coordenadas:** no hay vuelo ni marcador.
- **Que nada tape la zona:** la cámara se centra en lo que queda libre debajo del encabezado y a la derecha del menú, el panel y el historial. Al abrir o cerrar el panel o el historial, o al cambiar el tamaño de la ventana, se recentra en la zona elegida con el zoom que la deja caber.
- **Con la hoja del celular** (sección 9.6), los vuelos y encuadres se centran en lo que queda libre arriba de ella; si la hoja cambia de altura mientras el globo vuela, se recentra al terminar.
- **Rotación y zoom** (Benji, 29/11/2026: «que aumentes la velocidad del giro» y «que el mundo tenga una apariencia mucho más cercana»; `map/globeView.ts`): el globo mide 1.6 veces el alto libre (era 1.4; Benji lo quiso «un poquito más grande», 29/11/2026), o vez y media el ancho libre si es más angosto, como el celular de pie (zoom entre 2.2 y 3.2; desde 3 el giro se frena un poco, según la pantalla; el del monitor es 2) y gira a 6°/s, una vuelta por minuto (2.5 veces `map/spin.ts`). Tocar el globo lo detiene. Sin una zona a la vista (zoom menor a 4) vuelve a girar a los 8 s. Viendo una zona, la cámara se queda quieta («Quieto en el resultado») y, tras 30 s sin tocar nada (tampoco el ratón ni el teclado), se aleja a la vista de globo y gira. **«Girar»** (Benji, 29/11/2026: «por si no me quiero esperar los 30 segundos»), abajo a la derecha junto a «Ver de día» y la ⓘ de créditos (en el celular, redondo, debajo del de día/noche), hace eso mismo al momento. Ya no se usa `useIdleSpin` (5 minutos).
- Pendiente: tocar un punto en el globo para abrir su tarjeta.

### 9.6 En el celular

Benji, 27/11/2026: «tiene que estar pensado como si fuera para teléfono». Hasta 767 px de ancho (el ancho del panel del monitor), como en las aplicaciones de mapas:

- **Encabezado en un renglón:** logo, «Localizador», las secciones solo con su ícono (el nombre queda para el lector de pantalla) y la sesión solo con su ícono. Respeta la muesca del teléfono.
- **Globo en toda la pantalla.** Sin los botones de acercar y alejar (se usa el dedo); «de día / de noche» es un botón redondo arriba a la derecha.
- **Hoja de abajo** (`PhoneSheet` del monitor, adaptada), con tres alturas:
  - **baja:** solo el buscador y, mientras hay consultas, un renglón con su anillo («2 consultas en curso 0:42 · Preguntando a Telcel y Altán…»);
  - **media:** la mitad de la pantalla, con los avisos, las consultas en curso, la ficha y el historial (renglones, no tabla);
  - **alta:** casi toda la pantalla, para leer la ficha.
- **Cómo se mueve:** arrastrando el asa o el contenido, o tocando el asa (baja → media → alta → media). Sola: al buscar baja y se cierra el teclado (para ver el globo girar con su radar); al llegar un resultado o un aviso sube a la mitad; al tocar una consulta del historial o «Ver todos en el mapa» queda a la mitad. Sube junto con el teclado.
- **Medidas:** espacios de 4, 8, 12, 16 y 24 px; letra de 12, 14 y 16 px; el campo mide 48 px con letra de 16 px (con menos, el iPhone acerca la página al tocarlo) y abre el teclado de números; todo lo que se toca mide al menos 44 px (también la barrita del radio).
- **Animaciones** (en el celular y en la computadora; `styles/localizador.css`), una por momento:
  - al abrir, mientras el globo llega desde el espacio, baja el encabezado y entra el panel por la izquierda (la hoja sube en el celular);
  - con un número completo, el campo brilla en verde con una ✓; al intentar buscar sin uno que sirva, el campo se sacude;
  - el número que se manda entra a «Consultas en curso»; un aviso entra con una sacudida breve;
  - la ficha aparece deslizándose, el número de orden «brota» y lo nuevo se ilumina un momento;
  - el historial entra renglón por renglón; la barrita del radio estira la zona y la cámara la acompaña.
  Con «Reducir movimiento» del sistema, nada se anima.
- Revisado a 360, 375, 390 y 412 px de ancho, en horizontal (844 × 390, que ya usa el diseño de computadora), en tableta (768 × 1024) y en computadora (986, 1280, 1366 y 1440 px), sin textos cortados ni piezas encimadas: los títulos largos («Consultas en curso» con sus botones) pasan al renglón de abajo en vez de salirse, y «de día / de noche» queda arriba de los créditos del mapa.

---

### 9.7 Búsquedas automáticas (F6)

Benji (30/11/2026): «Yo como usuario puedo automatizar mis búsquedas que yo quiero y pues se va a estar haciendo el rastreo cada cierto tiempo». Como los envíos programados del monitor (su ADR-0046), con lo que Benji eligió el 01/12/2026 (ADR-0002).

- **Dónde:** la sección «Automáticas» del menú (para todos), y «Automatizar» en la ficha de un resultado, que abre el formulario con su número y su compañía.
- **El formulario:**
  - número y compañía;
  - nota opcional («Caso 123»);
  - desde el 06/12/2026 (ADR-0009; Benji: «nada más va a haber una fecha inicial, una fecha final y cada cuánto tiempo […] no hay un mínimo, ni un máximo, ni nada»), solo tres renglones, en hora de la Ciudad de México:
    - **inicio:** fecha y hora (cualquier minuto);
    - **fin:** fecha y hora; no antes del inicio;
    - **cada:** un número y minutos, horas o días; al menos cada minuto.

    La primera consulta es al inicio y luego una cada vez que pasa ese tiempo, mientras no pase del fin. Sin días de la semana, horas fijas ni topes. Las de antes (horas fijas o cada X minutos, ADR-0006) siguen corriendo igual; al editarlas quedan como «desde, hasta y cada cuánto»;
  - avisar por correo (sí/no);
  - «Enviar reporte a»: uno o varios correos (hasta 5), como chips; ver abajo.

  Dice en vivo la regla en palabras («Se consultará el 55 5000 6666 (Telcel) cada 4 minutos, desde hoy 23:19 hasta hoy 23:23.») y cuántas son, con la primera y la última («2 consultas en total · primera: hoy 23:19 · última: hoy 23:23»). Si el inicio ya pasó, avisa cuál será la primera.
- **Antes de guardar se confirma** con el gasto a la vista: «Se consultará 55 5000 5088 a Telcel 3 veces al día hasta el 07/12/2026: 21 consultas en total». El número va completo y con la compañía (Benji, 03/12/2026: tapado, «55 •••• 0001» no distingue 5550000001 de 5560000001); en los avisos, correos y la bitácora sigue tapado.
- **Sin tope diario** (desde el 06/12/2026, ADR-0009; antes, 12 al día por usuario y 48 por superusuario). «Automáticas» sigue diciendo cuántas consultas al día lleva programadas, solo como dato. Una búsqueda prendida tiene que tener al menos una corrida por hacer para guardarse, al crearla o al editarla, aunque solo cambie la nota (Benji, 03/12/2026; la API responde 422 con el motivo y el botón de guardar queda apagado con el mismo aviso). Las que ya estaban guardadas así siguen en la lista: se pueden pausar, alargar o borrar.
- **Cada búsqueda** muestra:
  - la regla en palabras, los días, el rango y «Próxima: hoy 15:00» (o «Empieza el 04/12» si aún no arranca);
  - la última corrida, con «Exitoso» o «Error»;
  - «Pausada» o «Terminó», según el caso;
  - «Pausar», «Editar» y «Borrar», este último con confirmación.

  Al pasar la fecha de fin se apaga sola.
- **Cada corrida:**
  - consulta a la compañía elegida a nombre de quien la creó: queda en la bitácora, en el historial con «Automática» y se ve en el globo como cualquier otra;
  - si el reloj llega más de 10 minutos tarde (la API estaba apagada), queda «Omitida» y no se repite.
- **Correo** (si se pidió y la cuenta tiene correo en «Accesos»):
  - asunto «Búsqueda automática: 55 •••• 5088 · Exitoso», más la hora y la nota;
  - nunca lleva la ubicación, la antena ni el IMEI;
  - sin correo en la cuenta, el formulario lo avisa.
- **Reporte PDF por correo** (Benji, 02/12/2026: «al igual que el monitor de noticias, simplemente nosotros pongamos el correo o los correos a los que queremos que nos llegue el reporte»):
  - en «Enviar reporte a» se escriben los correos (Enter, coma o «Agregar»); cada uno queda como chip con su «×». Se revisa la forma (la misma del monitor) y el tope de 5, en la pantalla y en la API (422 con `campo=reportEmails`);
  - tras cada corrida que consultó, a cada correo le llega el reporte adjunto en PDF y en HTML (el HTML desde el 13/12/2026; Benji: «necesito que se me mande el reporte y el html al correo»): el de la carpeta si la búsqueda es el seguimiento de un número de una carpeta, si no el de la consulta de esa corrida. Son los mismos archivos de «Generar reporte» (ADR-0005), generados a nombre de la dueña de la búsqueda, y van en un solo correo (Outlook y Gmail en Composio aceptan una lista de adjuntos);
  - asunto «Reporte 55 •••• 5088 · corrida 02/12/2026, 15:00 (CDMX)» y un cuerpo corto con la compañía, el resultado y la nota (la forma del correo de envíos del monitor). El número va tapado en el asunto y el cuerpo; el reporte sí lleva la ubicación;
  - sin bandeja ni reintentos: si un formato falla, el correo sale con el otro (o sin adjuntos) y lo dice; si un correo no sale, queda en el log (sin el número ni la dirección) y la corrida no se toca;
  - en la bitácora queda cuántos correos tiene la búsqueda, nunca cuáles.

### 9.8 Casos y trayecto (F7)

Benji (01/12/2026): «lo que queremos es tener el rastreo de todo», «súper pro tipo videojuego», cuidando las animaciones y el detalle. Las decisiones están en el ADR-0003.

- **Dónde:** la sección «Casos» del menú lateral, con su ícono de carpeta animado. «Agregar a caso» también está en cada fila del historial (el ícono de carpeta, junto a «Consultar de nuevo»). La ficha lo integrará al terminar su rediseño (`components/Cases/AddToCase.tsx` dice cómo).
- **Quién ve qué:** en «Casos» cada persona ve solo sus carpetas, también el superusuario. Las de las demás personas el superusuario las ve en «Accesos → Búsquedas → Carpetas» (Benji, 08/12/2026: «ahí solo tengo que ver las mías»), agrupadas por persona y filtradas por estado; se abren en «Casos» de **solo lectura** y «Volver a Búsquedas» regresa ahí. `GET /cases` sigue mandándole todas; la pantalla las separa.
- **La lista:** fichas de carpeta con nombre, estado, números y última actualización; filtro «Abiertas», «Cerradas» o «Todas» (abre en «Abiertas»); «+ Nueva carpeta».
- **La carpeta:**
  - nombre, notas y estado; «Editar», «Cerrar caso» o «Reabrir», y «Borrar» con confirmación;
  - cerrada, no se agregan ni se quitan números hasta reabrirla, pero su trayecto se sigue viendo;
  - los números, con su etiqueta («Sospechoso 1»), cuántas geolocalizaciones (consultas con coordenadas) tienen en el periodo elegido y la última de todo su historial: con «Todo», la cuenta de todo su historial («35 geos»); con fechas, las de esos días («12 geos en el periodo», con «+» si el servidor cortó);
  - por número: «Ver trayecto», «Seguir» y «Quitar» (con confirmación; sus consultas siguen en el historial). Tocar la tarjeta del número (el recuadro o el número) es lo mismo que «Ver trayecto»: pasa a ser el principal, el que sigue la cámara en «Seguir» (Benji, 02/12/2026);
  - «Agregar número» es solo el número y su etiqueta opcional; mientras se escribe, un desplegable sugiere los números del historial propio que tienen ubicación (flechas, Enter elige, Esc cierra; Enter en cualquiera de los dos campos lo agrega). Un número puede estar en varias carpetas. Benji, 04/12/2026: ya no se eligen consultas para ligar al caso; «Consultas del historial», su lista y su filtro «Con ubicación · Sin ubicación · Todas» se quitaron. «Agregar a caso» (desde Localizar o el historial) también solo agrega el número.
- **Qué consultas se ven: el periodo** (Benji, 04/12/2026). Arriba del mapa, en su propio renglón, «Hoy · 7 días · 30 días · Todo · Fechas» (de entrada, «Todo»). «Fechas» abre «Del [fecha] al [fecha]» con los días del atajo que estaba (con «Todo», vacíos: sin límite) y lleva el cursor a «Del»; en el calendario, Enter elige el día y pasa a «al», y Esc lo cierra sin cambiar nada. Los días son de calendario de la Ciudad de México («7 días» es hoy y los seis anteriores) y no pasan de hoy. Cada número trae todas sus consultas de esos días: nunca las canceladas; hasta 500, las más recientes, en orden de hora; si había más, un aviso discreto junto al periodo, «Se muestran las 500 más recientes» (donde no cabe en el renglón, como en la tableta, «Últimas 500»; los números, al pasar el ratón). El periodo vale para el mapa, la línea de tiempo, las cifras de cada número y «Generar reporte», también en la «Vista en globo», y se recuerda por carpeta solo en la memoria de la pestaña. Sin consultas en el periodo, el mapa lo dice: «No hay consultas en este periodo. Elige otras fechas o «Todo».»
- **Seguir cada X minutos:** crea una búsqueda automática de la F6 con una hora de inicio, cada X minutos (60 a 720), cuántas al día (hasta 8, sin pasar de medianoche), fecha de fin (30 días o menos) y correo opcional. Antes de guardar, el formulario muestra las horas que van a salir y lo que cuesta. Cuenta para el tope diario de la F6 (12 por usuario, 48 por superusuario). Quitar el número no borra su búsqueda automática.
- **El reproductor del trayecto:**
  - **Al abrirlo**, la cámara baja desde el espacio hasta encuadrar todas las antenas («Vista general») y ahí se queda mientras se reproduce.
  - **Controles:** play y pausa, 1×/2×/4×/8×, parada anterior o siguiente, y una barra que se arrastra, con una marca por parada (el color es la compañía; hueca, sin coordenadas). Con el teclado: espacio y flechas.
  - **«Todo el trazado»** (Benji, 04/12/2026): un interruptor a la derecha de los mandos, con el botón de tamaño de los mandos pegado (si no caben en el renglón, bajan juntos, siempre a la derecha). Encendido (de entrada), la ruta y todas las paradas se ven desde el inicio; apagado, la ruta, las paradas y los tramos que se tocan salen conforme los alcanza la reproducción (la estela, igual). Solo en el recorrido (en el mapa de calor no hay ruta), también en la «Vista en globo». Se recuerda en el navegador como «si» o «no», nunca con un número.
  - **«Vista en globo»**: el reproductor a pantalla completa, encima de todo; se sale con «Salir del globo» (siempre con su texto) o con Esc. Ahí los mandos siempre llevan su nombre, así que el botón de tamaño («Mandos con etiquetas» o «compactos») no sale. «Trayecto» y los chips de los números van en un renglón cuando el reproductor mide 720 px o más. En el celular el mapa mide lo mismo que en la carpeta (algo más de media pantalla) y la vista baja con el dedo, fuera del mapa.
  - **El marcador** viaja de antena en antena por el globo: un núcleo que brilla, un anillo que gira y una flecha con el rumbo. Deja una estela luminosa que se dibuja poco a poco. En cada parada aparece el radio de la antena (punteado si es el de referencia) y una onda de llegada.
  - **La cámara la elige la persona** (Benji, 04/12/2026: Play la ponía a seguir sola). Arriba del mapa, el grupo «Cámara» tiene dos botones y se ve cuál está puesto: «Vista general» (de entrada) encuadra todos los números a la vista y se queda quieta al reproducir; «Cámara: seguir» persigue al marcador del principal, inclinada y mirando hacia donde va: de cerca en la calle y de lejos de ciudad a ciudad. Play, pausa, parada anterior o siguiente, la barra, el periodo, el ojo de un número, el mapa de calor y la «Vista en globo» nunca cambian el modo. Si la persona mueve el mapa o toca una parada, la cámara queda libre (ningún botón puesto) hasta que elija otra vez; cerrar la ficha con ✕ o Esc la regresa a la vista general. Elegir a alguien en el selector «Cámara: …» es pedir «Seguir»; tocar un número de la lista o su marcador solo lo vuelve el principal.
  - **El panel de datos** (el HUD; Benji, 05/12/2026: «de manera vertical pegada al lado izquierdo del mapa… sin ocupar tanto espacio… lo más primordial»): un panel angosto arriba a la izquierda, dentro del mapa (188 px de ancho; 152 en un reproductor angosto, como el de la tableta o el celular; 212 en uno de 1100 px o más), de vidrio oscuro mate con el filo cian fino y una sombra suave, sin brillos. De arriba abajo: la cuenta del color del número (con un solo número sin color elegido, la de la compañía de su marcador), el número y su etiqueta; «Parada 3 de 9» y, debajo, el logo de la compañía con «Sin coordenadas» o «Automática» si aplica (si el número aún no consulta a esa hora, «Empieza el 02/12 09:00»); la hora del reloj y la fecha (Ciudad de México); el lugar bajo el marcador (alcaldía o municipio, de las capas de INEGI; dos renglones a lo más) con el radio de la antena; y, en chico, lo recorrido y el total. La **velocidad estimada** ya no va aquí: sigue en la ficha de cada parada, con su advertencia (es la distancia en línea recta entre antenas dividida entre el tiempo que pasó, no la velocidad real). Se pliega a su cabeza: toda la cabeza es el botón (con el dedo mide 44 px de alto) y la elección se recuerda en la pestaña para todos los paneles. Nada queda encima ni debajo de él: las coincidencias de arriba van a su derecha, los avisos del centro se centran en lo que queda del mapa, la cámara encuadra en lo que no tapa (desplegado en un mapa ancho, a su derecha; plegado o en el mapa alto del celular, debajo) y las fichas de las paradas no quedan bajo él; en un mapa chico, mientras la ficha de una parada va fija en esa esquina, el panel se esconde.
  - **Sin sonido.**
  - **Los tramos duran lo mismo** (3 s a 1×) aunque entre consultas haya horas; la hora real la dice el panel de datos.
  - **Una parada sin coordenadas** sale en la línea de tiempo, pero el marcador sigue de largo hacia la siguiente con punto.
  - **Con «Reducir movimiento»**, va de parada en parada, sin vuelos ni suavizado.
  - **Varios números** (Benji, 02/12/2026; reubicado el 04/12/2026): cada número de «Números del caso», la lista de la izquierda, lleva su ojo y su color; los chips que iban arriba del mapa se quitaron para darle ese alto («quitemos los números de arriba para que se recorra un poquito el mapa») y solo quedan en la «Vista en globo», donde la lista no se ve: cada chip lleva solo el número, su ojo y su color (sin etiqueta ni «Principal»; la etiqueta sale al pasar el ratón y el lector de pantalla oye las dos), y el principal se distingue por el borde de su color y la mira. Tocar el número lo vuelve el principal, el que sigue la cámara en «Seguir» (su renglón lleva la mira y «Principal»); el ojo lo muestra u oculta en el mapa (cualquiera, mientras quede uno a la vista); el cuadrito abre una paleta de colores que se leen en el globo de noche y de día, y el color se aplica a la ruta, la estela, las antenas, el marcador y su pista. El color se recuerda por carpeta y número solo en la memoria de la pestaña (nunca en el navegador). También eligen al principal: tocar su marcador o una antena suya en el globo, el selector «Cámara: …» junto a «Cámara: seguir» (cada número con la cuenta de su color antes de su nombre, en el campo y en la lista) y la tarjeta del número en la carpeta. El panel de datos es el suyo (en la cabeza, la cuenta de su color, su número y su etiqueta) y sus cifras son las de ese número; cambiar de principal entre los que ya se ven no reinicia la reproducción.
  - **Los prendidos se recuerdan** (Benji, 05/12/2026: «si antes de salir de la carpeta dejaste prendido, por ejemplo, el morado y el rojo, cuando vuelvas a entrar estén prendidos esos dos»): los números con el ojo prendido y el principal se guardan **en el servidor, por persona y por carpeta** (`PUT /cases/{id}/view`, ADR-0008), medio segundo después del último cambio (y al salir de la carpeta, si quedó uno pendiente). Al abrir la carpeta, o al recargar la página, se prenden los que se dejaron; los que ya no están en la carpeta se ignoran y, si no queda ninguno, se prende el principal. Sin nada guardado, como siempre: solo el principal. No se guarda en el navegador (un número nunca queda en `localStorage`). El superusuario que abre una carpeta ajena guarda su propia vista; la de la dueña no cambia. Si guardar falla, la pantalla sigue igual y lo elegido se queda en la memoria de la pestaña.
  - **Una pista por número** en la línea de tiempo, apiladas, cada una de su color, con su nombre (la etiqueta o el número tapado, «55 •••• 0002») y sus marcas. Comparten el reloj y un solo cursor, una raya que cruza todas; la barra que se arrastra es una sola («Línea de tiempo del trayecto»). Con un solo número se ve como siempre.
  - **«Recorrido / Mapa de calor»** (Benji, 02/12/2026; desde el 04/12/2026, «de menos geos a más geos»), un control segmentado junto a las cámaras. El calor esconde el recorrido y el HUD, y pinta una capa `heatmap` con las antenas de todos los números que se ven. Usa exactamente la fórmula del reporte (ADR-0005, punto 9; `ui/trajectoryHeat.ts`): cada consulta con coordenadas es una geo; un sitio es un número en unas coordenadas redondeadas a 4 decimales, y pesa sus geos entre las del sitio con más (el más caliente vale 1; donde dos números comparten antena, la capa suma sus dos puntos). Ya no se estima tiempo. Rampa mate de seis paradas (de azul pizarra casi transparente a azul acero, olivo, mostaza y rojo óxido), intensidad y radio por zoom para no saturar de lejos ni de cerca, y leyenda «Menos geos … Más geos» con las cifras reales («1 geo», la mitad y el tope, cada una donde cae en la rampa). Tocar una zona acerca el mapa a nivel calle y abre su ficha: el lugar, la antena, «N geos registradas aquí» entre todos los números, cuántas de cada uno y la primera y la última. Al cambiar a calor se pausa la reproducción. Funciona igual a pantalla completa.
  - **Colores mate** (Benji, 04/12/2026, por su jefe: «que no sean tan IA o tan brillosos… un poquito más mate»): la paleta de fábrica de los números (`LANE_COLORS`, la misma del reporte) es `#4a90b8`, `#b0607e`, `#8f9e45`, `#8170b8`, `#c06a52`, `#c4a443`, `#5a74b0`, `#4f9a7c` y `#c57f3e`, en el orden en que entran los números a la carpeta (05/12/2026: el primero que entró toma `#4a90b8` y cada uno nuevo, el siguiente; al agregar uno, los demás no cambian de color, y al quitar uno, los que entraron después bajan un color), y la paleta para elegir otro usa saturación de 45 % con la luz acotada, de modo que todo color contraste 3:1 o más con el borde oscuro de la ruta (WCAG 1.4.11). Cada color se ve como una cuenta con relieve discreto (luz arriba y sombra corta, `styles/colores3d.css`) en la paleta, la línea de tiempo, las coincidencias y las fichas del mapa. La estela ya no lleva halo ni núcleo blanco (una sombra corta la despega del mapa), las paradas también son cuentas con relieve y los brillos de la HUD se atenúan dentro de «Casos»; se queda el destello que recorre la ruta.
  - **Coincidencias** (Benji, 03/12/2026; rediseño del 04/12/2026), debajo de la línea de tiempo: dos números a menos del radio entre sus antenas y con menos de 30 min entre sus consultas, la misma regla del reporte, escrita en la cabeza del registro («a menos de 500 m y 30 min») junto a cuántas ya pasaron en la reproducción («1 de 2»). El **radio** se ajusta ahí mismo, «Radio [−] 0.5 km [+]», de 100 m a 5 km en pasos de 100 m (500 m de fábrica); también se escribe (Enter lo aplica, Esc regresa al de antes). Se recuerda por carpeta solo en la memoria de la pestaña (`store/coincidenceRadius.ts`), y el reporte de la carpeta puede pedir el mismo (`coincidenceRadiusOf`, para su `coincidenceM`). Cada coincidencia es una tarjeta con los dos números (su cuenta de color, compañía, hora y antena), la distancia y los minutos; las que aún no ocurren se ven tenues y la que está ocurriendo sale como aviso sobre el mapa («Coincidencia: A y B a 357 m (10 min)»). **Elegir una** pausa la reproducción, lleva el reloj a ese momento y el mapa vuela una sola vez a encuadrarla, sin perseguir a nadie: el círculo del radio en el punto medio, la línea entre las dos antenas y un anillo en cada número, con la ficha «Coincidencia N» (el lugar —alcaldía y estado de las capas de INEGI, o las coordenadas—; cada número con su cuenta, nombre, logo de su compañía, fecha y hora y antena; abajo la distancia, los minutos y el radio). La ficha va junto al círculo; en un mapa chico se fija a la izquierda (o arriba, en el celular) y el encuadre le deja su lugar. La ✕ o Esc la cierran y regresan a la vista de antes (a la vista general si se eligió desde el globo lejano); Play o pasar a calor también la cierran. En ventanas chicas (menos de 1360 px de ancho o de 900 px de alto) la lista empieza plegada, se pliega al elegir una para darle el alto al mapa y se vuelve a abrir al cerrar la ficha; si el mapa no se ve completo (en el celular), elegir una lo trae a la vista.
  - **Fluidez** (02/12/2026): en cada cuadro solo se manda al mapa lo que cambió (estelas, relaciones, destello), el lugar bajo el marcador se lee unas 3 veces por segundo andando y una sola vez detenido, las medidas del mapa y del HUD se leen al cambiar de tamaño (no en cada cuadro) y los chips, las cámaras, las paradas y las pistas no se repintan con el reloj.

### 9.9 Reportes (F7, ADR-0005)

Benji (02/12/2026): «que me pueda dar tanto un PDF como un HTML dinámico… para cualquier carpeta o búsqueda individual».

- **Dónde:** «Generar reporte» en el encabezado de cada carpeta, en la ficha de un resultado y en cada fila del historial (ícono de documento). Una ventana deja elegir **PDF** o **HTML interactivo**. El de una carpeta lleva el periodo elegido arriba del mapa (sección 9.8) y la ventana dice cuál («con sus consultas del 28/11/2026 al 04/12/2026»); con «Todo», todo el historial de cada número.
- **Qué lleva una carpeta:** nombre, estado, notas y quién la creó; el periodo («Del 01/12/2026 al 04/12/2026», «Desde el …», «Hasta el …» o «Todo el historial») y el radio de coincidencia con que se pidió (Benji, 04/12/2026); por número, su etiqueta, su seguimiento automático y todas sus consultas del periodo (las 500 más recientes); cada consulta con hora, compañía, estado, coordenadas, radio, antena (LAC/CI, MCC/MNC), IMEI y modelo; el tramo desde la anterior (distancia y velocidad estimada); y totales: distancia, velocidad media y horas. Si el equipo ya tiene ficha guardada (ADR-0004), su foto y características.
- **Qué lleva una consulta:** lo mismo para un solo punto.
- **PDF:** portada Oráculo, resumen, mapa fijo del trayecto (SVG: puntos numerados, ruta, radios, escala y norte), tabla de consultas por número, fichas del equipo, búsquedas automáticas ligadas y nota de método. En cada hoja: expediente, «USO INTERNO · CONFIDENCIAL», fecha de generación, usuario y número de página.
- **Mapa de calor «¿Dónde se registraron más geos?»** (en el PDF y en el HTML; Benji, 04/12/2026: «de menos geos a más geos»): cada consulta con ubicación es una geo; las del mismo número en el mismo sitio se cuentan, y el calor de cada sitio es sus geos entre las del sitio con más geos del reporte (el más caliente vale 1). Rampa mate, de azul acero a rojo óxido, y leyenda «Menos geos … Más geos» con las cifras («1 geo» … el máximo). En el PDF, una figura sobre las mismas calles y la tabla de los 5 lugares (lugar, geos, número, primera y última); en el HTML, cada sitio dice «N geos registradas aquí», con las de cada número, la primera y la última. Números exactos en el ADR-0005, punto 9 (los mismos que debe usar «Casos»).
- **«Coincidencias»** (en el PDF y en el HTML): dos números a menos del radio elegido (500 m de fábrica; de 100 a 5000 m) y con menos de 30 min entre sus consultas, la misma regla del trayecto de «Casos». El reporte escribe la regla con el radio con que se armó.
- **HTML interactivo:** un solo archivo que se abre sin servidor, con la apariencia y los mandos del trayecto de «Casos»:
  - mapa con las calles de la zona guardadas dentro del archivo (se ve sin red y con doble clic), o fondo oscuro si la API no pudo bajarlas;
  - chips por número, puntos numerados, ruta, radios tenues y estela;
  - el panel de datos de «Casos» (Benji, 05/12/2026): vertical y angosto, arriba a la izquierda del mapa, con la cuenta del color del número, el número y su etiqueta, «Parada N de M» con la compañía y «Automática» o «Sin coordenadas», la hora y la fecha, el lugar con el radio de la antena, y lo recorrido y el total; sin velocidad (queda en «Velocidad por tramo», la tabla y la cifra «Velocidad media»). Se pliega tocando su cabeza, con varios números es el del que sigue la cámara, en el calor se esconde y no se imprime; la cámara encuadra en lo que no tapa;
  - colores mate, los mismos de «Casos» (Benji, 04/12/2026), y marcadores con un relieve discreto, sin brillos de neón;
  - reproducción con Play, parada anterior y siguiente, 1×/2×/4×/8×, línea de tiempo con una pista por número, cámara que sigue y vista general;
  - modo «Recorrido / Mapa de calor» con leyenda en geos;
  - filtros por número, compañía y fechas;
  - mapa, tabla, línea de tiempo y gráfica enlazados al pasar el mouse; tarjeta al hacer clic; fichas del equipo;
  - totales que se recalculan con los filtros;
  - botón de imprimir.
- **Seguridad:** solo lo que la persona puede ver; cada reporte queda en la bitácora; el número va en el cuerpo de la petición, nunca en la URL ni en el nombre del archivo.

## 10. Integración con Oráculo

Igual que el monitor (`../monitor-noticias/docs/gateway-oraculo.md`):

- **Hub:** módulo externo en el hub, con su slug (pendiente), entrada `/m/<slug>/` y `href` a la raíz de nginx de la VM.
- **Llaves:** cada persona tiene una llave `orc_live_…` que genera el módulo en «Accesos» y que Oráculo guarda y reenvía como `Authorization: Bearer`. Sin entrada con contraseña.
- **Encabezados:** `X-Oraculo-User`, `X-Oraculo-User-Id` y `X-Oraculo-Module` llegan para la bitácora; quién es la persona lo dice solo la llave.
- **nginx:** confía solo en las IP del gateway (`ORACULO_GATEWAY_IPS`) y en la VM se usa `GATEWAY_ONLY=si`.
- **Rutas relativas:** la misma compilación sirve en la raíz y detrás del gateway.
- **Tiempo de espera:** las consultas tardan hasta unos 4 minutos, pero son turnos (sección 7.3): cada petición responde al momento, así que basta el de 60 s de `/api`. No hacen falta las rutas largas de 240 s del monitor.
- **Entrega:** al final, un `docs/gateway-oraculo.md` propio para el programador del core, con el mismo formato que el del monitor.

---

## 11. Seguridad y auditoría

- **Credenciales:** las del servicio interno solo en el `.env` del backend. Nunca llegan al navegador ni a la bitácora.
- **Bitácora:** cada consulta queda en `lookups`, incluidas las fallidas. Solo el superusuario la lee.
- **El identificador** viaja en el cuerpo, no en la URL (sección 8), y no aparece en los logs de texto (solo `lookup_id`).
- **Freno de consultas:** límite por persona, por ejemplo 30 por minuto, para que un error del frontend o un uso indebido no sature el servicio interno. **VERIFICAR** el número con el límite real del servicio.
- **Enlace externo:** solo `https://`, abierto en otra pestaña con `noopener noreferrer`.
- **CSP:** se copia la del monitor (`nginx/encabezados-seguridad.conf`). Como Google Maps se abre en otra pestaña, no hace falta agregarle excepciones.
- **Reportes (ADR-0005):** cada reporte generado queda en `audit_log` (`report.case_generated` o `report.lookup_generated`: persona, IP, carpeta o consulta, formato), sin el número completo. El archivo no se guarda en el servidor.

---

## 12. Piezas que se copian del monitor

El inventario vivo es `docs/piezas-del-monitor.md`, con la lista exacta de archivos y sus huellas. La primera copia salió del commit `a745797` del monitor (ADR-0001). Esta tabla es el resumen.

| Pieza | Origen en el monitor | Cambios esperados |
|---|---|---|
| Globo y movimiento | `frontend/src/map/` (`setup`, `style`, `spin`, `flight`, `framing`, `motion`, `space`, `workers`, `attribution`) | Ninguno. **No** se copian `newsLayers` ni `muro/` |
| Radar | `frontend/src/map/radar/` | Ninguno (opcional, F4) |
| Fondo espacial | `frontend/src/components/Space/`, `src/ui/constellation.ts` | Ninguno |
| Kit de interfaz | `frontend/src/components/ui/` (`Hud*`, `Icon`, `SectionHeading`, `DecodeText`, `CountUp`…) | Ninguno |
| Utilidades | `src/ui/` (`motion`, `copyText`, `select`) | Ninguno |
| Estilos, fuentes y marca | `src/styles/`, `src/assets/fonts`, `src/assets/brand`, `public/globo.svg` | Solo quitar reglas que nombren piezas de noticias, en un commit aparte |
| Configuración de rutas | `src/config/api.ts` (`BASE_URL`, `pageBase()`) | Ninguno |
| Acceso (pantalla) | `components/Auth/`, `components/Access/`, `hooks/useAuth`, `useAccess`, `useAppConfig`, `services/http`, `auth`, `access`, `appConfig` | Quitar las referencias a búsquedas y envíos |
| Acceso (backend) | `domain/access.py`, `credentials.py`, `audit_trail.py`, `api/v1/auth.py`, `access.py`, `app_config.py`, `health.py`, `adapters/persistence/access_*`, `audit_trail_repository.py`, `adapters/security/` | Recortar lo que dependa de noticias |
| nginx | `nginx/*.conf*` | Quitar las rutas largas de 240 s y el *mount* `/noticias/` |
| Infraestructura | `Makefile`, `scripts/` de arranque, `make instalar-servicio`, `make crear-llave` | Sin Celery ni geodatos de INEGI |
| Geodatos | Mapa base y texturas NASA (`make geo-basemap`, `make geo-earth`) | Se copian los archivos generados, no se regeneran |
| Herramientas | `eslint`, `prettier`, `tsconfig`, `ruff`, `mypy`, `pre-commit` | Ninguno |

---

## 13. Fases

Cada fase cierra con su tag `v0.<N>.0`, su resumen de cierre y la aprobación de Benji.

### F0 — Cimientos y copia de piezas

Benji pidió el 25/11/2026 que la copia de piezas entre en la F0.

**Procesos propios.** El `make down` del monitor apaga los servicios del sistema (`service postgresql|redis-server|nginx stop`). Por eso el módulo **no usa esos servicios**: levanta sus propios procesos, sin `sudo`. En la WSL de Benji el usuario es root: PostgreSQL corre como el usuario `postgres` de Linux (`initdb` no acepta root).

| Servicio | Puerto | Cómo |
|---|---|---|
| PostgreSQL 16 | 5433 | Directorio de datos propio (`/var/lib/localizador/pg` si se corre como root; si no, `~/.local/share/localizador/pg`; con `initdb` y `pg_ctl`). Como no se registra en `/etc/postgresql`, `service postgresql stop` no lo toca |
| Redis | 6380 | `redis-server` propio con su archivo de configuración. Además, prefijo `localizador:` en sus llaves |
| API | 8001 | uvicorn, con su entorno en `~/.venvs/localizador` |
| nginx | 8081 | Proceso maestro propio (`nginx -p … -c …`) |
| Vite (desarrollo) | 5174 | |

El monitor usa 5432, 6379, 8000, 8080 y 5173.

**Tareas**
- **Verificar entorno:** WSL, Python 3.12, Node, PostgreSQL, Redis, nginx y espacio. Si algo no funciona, **detenerse y reportar**.
- **Copiar las piezas** del monitor sin cambios, en un solo commit, con el inventario `docs/piezas-del-monitor.md` (ADR-0001).
- **Infraestructura:**
  - `Makefile` (`bootstrap`, `up`, `down`, `status`, `logs`, `test`, `lint`, `format`, `migrate`, `db-shell`, `geo-copiar`);
  - scripts de los procesos propios;
  - nginx;
  - `.env.example` y `.gitignore`;
  - `pyproject.toml` y `package.json` con las versiones exactas del monitor.
- **Base propia:** migración Alembic 0001 con las tablas de acceso y la bitácora `lookups`.
- **Recorte:** quitar de las piezas copiadas lo que es de noticias para que compilen. Pantalla mínima: barra de secciones, globo y panel vacío.
- **Diagnóstico:** `/health` de la base y de Redis.
- **Documentación:** README con arranque desde cero.

**Criterios de aceptación**
- `make up` levanta todo **sin afectar al monitor**: los dos responden a la vez en la PC de Benji.
- Un `make down` en cualquiera de los dos proyectos no apaga al otro.
- `/health` responde OK.
- `make test` y `make lint` pasan.
- `git status` del monitor queda igual que antes de la fase.

### F1 — La pantalla del monitor, vacía

**Tareas**
- Terminar de armar la pantalla con las piezas ya copiadas:
  - `HudDock` con «Localizar»;
  - globo con el mapa base y las texturas;
  - fondo espacial;
  - panel flotante vacío.
- Ajustar la homologación visual comparando con el monitor.

**Criterios de aceptación**
- Puestas lado a lado, la pantalla se ve **igual** que la del monitor: misma barra, mismos colores, mismo globo y mismo giro. Benji lo revisa con capturas de las dos.
- Las pruebas copiadas pasan.

### F2 — Acceso y gateway

**Tareas**
- Copiar usuarios, llaves, «Accesos», el freno de intentos y la configuración de gateway en nginx.
- Migraciones Alembic de las tablas de acceso.
- Comando `make crear-llave`.

**Criterios de aceptación**
- Sin llave → «Acceso denegado».
- Con llave válida en el encabezado → entra.
- Con `X-Oraculo-Module` → «Tu acceso lo da Oráculo».
- Pruebas copiadas y nuevas pasan.

### F3 — Adaptador de las fuentes

**Requisito:** las respuestas a la sección 7.3, con una respuesta real anonimizada de cada fuente.

**Tareas**
- Dominio:
  - `LookupQuery` y `Location`;
  - validación del identificador y de las coordenadas;
  - excepciones de dominio.
- Adaptador:
  - `LocationSourcePort`;
  - el adaptador HTTP, que se instancia una vez por fuente;
  - fixtures grabados y anonimizados.
- Caso de uso, tabla `lookups` y `POST /lookups`.
- Freno de consultas por persona.
- Comando `make probar-fuente ARGS="--fuente a --id REF-1001"`. Es **una** consulta real y pide confirmar antes de hacerla.

**Criterios de aceptación**
- Las pruebas cubren encontrado, sin coordenadas, no encontrado, inválido, timeout, 5xx y credenciales rechazadas, todo sin red.
- Una consulta real a cada fuente, con la aprobación de Benji, muestra la respuesta cruda y la normalizada lado a lado.
- Cada consulta queda en `lookups`.

### F4 — Panel de consulta y globo

**Tareas**
- Buscador con fuente, estados de carga y de error.
- Tarjeta de detalle.
- Vuelo y capa de marcadores.
- Historial de sesión con filtros.
- Prueba de humo del flujo H1 y H2.

**Criterios de aceptación**
- Benji recorre de punta a punta, en el navegador, las historias H1 a H5 con datos de las fuentes.
- La bitácora de H6 se ve en «Accesos».

### F5 — VM e integración con Oráculo

**Tareas**
- VM de Proxmox, servicio de systemd y base en el PostgreSQL general de Oráculo.
- `GATEWAY_ONLY=si`.
- `docs/gateway-oraculo.md` para el core.
- Alta en el hub y llaves de las personas.

**Criterios de aceptación**
- Desde el hub de Oráculo, un analista con llave abre el módulo y completa H1.
- Abrir la IP de la VM directo responde 403.
- Al reiniciar la VM, el módulo arranca solo.

### F6 — Búsquedas automáticas

Benji, 30/11/2026, aprobada el 01/12/2026 (ADR-0002).

**Tareas**
- Reglas del horario (`domain/schedule.py` copiado del monitor) y de las búsquedas automáticas: fecha de fin, tope diario y corridas que tocan.
- Migración `0005`: `automatic_lookups`, `automatic_lookup_runs`, `automatic_notices` y `lookups.automatic_lookup_id`, con seguridad por filas.
- El reloj dentro de la API (`AUTOMATIC_LOOKUPS_ENABLED`) y `/automatic-lookups`.
- Avisos por correo con Composio (`MAIL_ENABLED`).
- Reporte PDF por correo (02/12/2026): migración `0008` (`automatic_lookups.report_emails` y el índice de `case_numbers.automatic_lookup_id`), «Enviar reporte a» en el formulario y `SendAutomaticReports` en el reloj. Sale con `MAIL_ENABLED` y la misma cuenta de Composio; no pide variables nuevas.
- Sección «Automáticas», «Automatizar» en la ficha y «Automática» en el historial.
- Cada X minutos y rango de fechas (02/12/2026, ADR-0006): migración `0009` (`schedule_mode`, `interval_*` y `starts_on`), `domain/automatic_plan.py` (el cálculo de las corridas que usan la tarjeta, el tope y el reloj) y su espejo `ui/automaticPlan.ts` para la vista previa.

**Configuración** (`.env.example`): `AUTOMATIC_LOOKUPS_ENABLED` (el reloj; apagado de fábrica porque prendido hace consultas reales), `MAIL_ENABLED` (apagado; con `true` exige `COMPOSIO_API_KEY`, `COMPOSIO_USER_ID` y `MAIL_ACCOUNT_ID`), `MAIL_PROVIDER` (`outlook` o `gmail`) y `LOCALIZADOR_URL` (el enlace del correo). Con el correo apagado no se juntan avisos. El correo va al de la cuenta de cada persona (`users.email`, en «Accesos»).

**Criterios de aceptación**
- Con un número de prueba programado a la hora siguiente, la corrida aparece sola en el historial y en el globo, y su correo llega sin ubicación.
- Con correos en «Enviar reporte a», tras la corrida llega a cada uno el reporte adjunto en PDF y en HTML; si Composio o el reporte fallan, la corrida queda anotada igual.
- Nunca se lanza dos veces la misma corrida, aunque haya dos procesos de la API.
- El tope diario, las 8 horas y la fecha de fin se respetan en la API, no solo en la pantalla.
- «Cada 30 minutos desde las 14:00, 6 veces, los jueves» corre de 14:00 a 16:30 cada jueves; con rango del 04/12 al 08/12, ninguna corrida cae fuera de esas fechas.

### F7 — Casos y trayecto

Benji, 01/12/2026 (ADR-0003). Rama `feat/f7-casos-trayecto`, sobre la F6.

**Tareas**
- Reglas de las carpetas (`domain/cases.py`): nombre, notas, estado, números, etiquetas, qué consultas cuentan y el horario de «Seguir cada X minutos».
- Migración `0006`: `cases`, `case_numbers` y `case_lookups`, con seguridad por filas (leer las propias o todas el superusuario; cambiar solo las propias). `case_lookups` no se usa desde el 04/12/2026 (ADR-0003, punto 4).
- Migración `0011` (05/12/2026, ADR-0008): `case_shown_numbers`, los números prendidos de cada persona en cada carpeta (cada quien lee y escribe solo los suyos).
- Casos de uso, repositorio de PostgreSQL y `/cases` (sección 8). El trayecto se arma con `lookups`.
- Sección «Casos» del menú con su ícono animado, lista de carpetas, vista de carpeta y reproductor del trayecto (sección 9.8).
- «Agregar a caso» en el historial; la pieza queda lista para la ficha.

**Criterios de aceptación**
- Una persona no ve las carpetas de otra. El superusuario las ve todas y no puede cambiar ninguna ajena, tampoco llamando a la API directamente.
- Un número puede estar en varias carpetas. Quitarlo no borra sus consultas ni su búsqueda automática.
- El trayecto sale en orden de hora, con todas las consultas del número en el periodo elegido (de entrada, todo el historial; días de la Ciudad de México, los dos inclusive; las 500 más recientes, con `truncated` si había más). Desde el 04/12/2026 ya no hay `includeAll` ni consultas ligadas a mano.
- Con números simulados, el reproductor recorre las paradas con play, pausa, las cuatro velocidades y la barra. Las paradas sin coordenadas salen en la línea de tiempo sin mover el marcador. Con «Reducir movimiento» no hay animación.
- «Seguir cada X minutos» crea una búsqueda automática que respeta el tope y las reglas de la F6.

---

## 14. ADRs iniciales

| ADR | Título | Estado |
|---|---|---|
| [0001](adr/0001-copiar-piezas-del-monitor.md) | Copiar las piezas visuales y de acceso del monitor en lugar de un paquete compartido | Aceptado |

**Decisiones heredadas del monitor, sin ADR propio aquí:**

- arquitectura hexagonal e idioma (su 0001);
- entorno sin Docker en WSL (su 0006);
- MapLibre v6 (su 0007);
- httpx2 (su 0010);
- Tierra realista y fondo espacial (su 0017);
- acceso con llave (sus 0042, 0047, 0120, 0121 y 0124);
- gateway (sus 0119 y 0123);
- freno de intentos (su 0125).

Si alguna se aparta, se escribe un ADR aquí.

---

## 15. Riesgos y preguntas abiertas

**Preguntas para Benji:**

1. **Nombre del módulo** y su slug en Oráculo. `localizador` es provisional.
2. **Nombres de las dos fuentes** como los verá el analista. ¿Se elige una, o conviene una opción «Ambas» que consulte las dos a la vez y muestre dos tarjetas?
   - **Recomendación:** empezar con «se elige una», que es más simple y gasta la mitad de consultas, y agregar «Ambas» si se pide.
3. **¿Qué guarda la bitácora del resultado?**
   - **Recomendación:** guardar la ubicación normalizada completa (`result` jsonb). Así se puede responder «qué vio esta persona», no solo «qué buscó».
   - Si los datos son sensibles, la alternativa es guardar solo el estado y el `id`.
4. **Nombres de campo en el JSON.** *Resuelta en la F4 (26/11/2026): camelCase con alias de Pydantic.* El contrato acordado usa *camelCase* (`sectorCode`), y la API del monitor usa *snake_case* (`display_name`).
   - **Recomendación:** respetar el *camelCase* acordado, porque es el contrato que ya se dio, con un alias de Pydantic, y anotarlo en `docs/api.md`.
   - Si se prefiere homologar con el monitor, este es el momento de cambiarlo.
5. **Filtros:** confirmar los de la sección 9.4.
6. **¿Quién puede consultar?** ¿Cualquier persona con llave o solo ciertos roles? El monitor tiene `user` y `superuser`.
7. **Todo lo de la sección 7.3** (formato crudo, autenticación, red).

**Riesgos:**

| Riesgo | Mitigación |
|---|---|
| Las piezas copiadas se desalinean del monitor con el tiempo | Inventario con commit de origen; revisión al cerrar cada fase del monitor (ADR-0001) |
| El servicio interno cambia su formato sin aviso | Todo el formato crudo vive en el adaptador; fixtures grabados detectan el cambio en las pruebas |
| Los dos proyectos chocan en la PC de desarrollo | Puertos y base propios desde la F0 |
| Datos sensibles en logs o fixtures | Identificador en el cuerpo, logs solo con `lookup_id` y fixtures anonimizados |
| La VM nueva no alcanza el servicio interno por red | Confirmar la ruta de red (pregunta 7.3.8) antes de la F5 |

---

## 16. Historial del documento

| Versión | Fecha | Cambio |
|---|---|---|
| 0.1 | 25/11/2026 | Borrador inicial con el contrato normalizado, el layout y la decisión de copiar piezas del monitor. |
| 0.2 | 25/11/2026 | ADR-0001 aceptado (copiar de `a745797`, `Origen:` en commits e inventario). La copia y los procesos propios pasan a la F0. |
| 0.3 | 25/11/2026 | Sección 6: esquema real de la migración `0001` (tablas copiadas, seguridad por filas, `lookups` de solo inserción; las bitácoras solo llevan `created_at`). |
| 0.4 | 26/11/2026 | Sección 9.5: el punto de conexión del globo (`target` en `store/globe.ts`, `map/targetLayer.ts`). |
| 0.5 | 01/12/2026 | F6, búsquedas automáticas (ADR-0002): secciones 4, 5.1, 5.4, 6, 8, 9.7 y 13. |
| 0.6 | 01/12/2026 | F7, carpetas de casos y trayecto (ADR-0003): secciones 4, 6, 8, 9.8 y 13. |
| 0.7 | 02/12/2026 | Reportes de casos y consultas en PDF y HTML interactivo (ADR-0005): secciones 4, 5.4, 8, 9.9 y 11. |
| 0.8 | 02/12/2026 | Reportes: mapa de calor por tiempo de permanencia en PDF y HTML, y HTML con el estilo y los mandos del trayecto de «Casos» (ADR-0005, puntos 8 y 9): sección 9.9. |
| 0.9 | 02/12/2026 | Búsquedas automáticas cada X minutos y con rango de fechas, tope por fecha (ADR-0006): secciones 4, 6, 8, 9.7 y 13 (F6). |
| 0.10 | 04/12/2026 | «Casos»: todas las geos de cada número por periodo, calor por número de geos, radio de coincidencia editable y colores mate (ADR-0003, punto 4; ADR-0005, puntos 1, 2, 4, 5, 8 y 9): secciones 6, 8, 9.9 y 13 (F7). |
| 0.11 | 04/12/2026 | «Casos» en pantalla: calor por número de geos igual al reporte, colores mate con relieve y coincidencias con radio editable, ficha en el mapa y lista que se pliega en ventanas chicas (ADR-0005, punto 9): sección 9.8 (F7). |
| 0.12 | 06/12/2026 | Búsquedas automáticas: solo inicio, fin y cada cuánto, sin topes (ADR-0009): secciones 4, 8 y 9.7. |
