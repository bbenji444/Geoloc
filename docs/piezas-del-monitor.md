# Piezas copiadas del Monitor de Noticias

Inventario vivo de lo que este módulo trae de `../monitor-noticias` (ADR-0001). Se actualiza en el mismo commit que copia o adapta una pieza.

## Copia inicial (F0, 25/11/2026)

- **Origen:** `monitor-noticias@a745797` (rama `feat/f12-gateway-oraculo`), extraído con `git archive`. Ni la rama ni los archivos del monitor cambiaron.
- **Archivos:** 223. 216 llegaron en el commit de copia (205 idénticos byte por byte y 11 con una sola sustitución mecánica, abajo). Después, idénticos y cada uno en su propio commit: `GraphicsBoundary.tsx` (F0) y `EarthToggle.tsx`, `useIdleSpin.ts`, `useMediaQuery.ts` y sus pruebas (F1), y `PhoneSheet.tsx` (F4), y `application/clock.py`, `domain/schedule.py` y su prueba (F6, el horario de las búsquedas automáticas, ADR-0002), y `components/Deliveries/schedule.ts` (F6, el mismo horario en la pantalla). Cada uno conserva la ruta que tenía en el monitor.
- **Huellas:** las primeras 12 cifras del SHA-256. «Origen» es el blob en `a745797` y «Local» es el archivo como entró al commit de la copia. Las adaptaciones posteriores se anotan en la columna «Adaptación».
- **Adaptada en otra ruta (F6, ADR-0002):** `backend/app/adapters/delivery/composio_channels.py` dio `backend/app/adapters/mail/composio_mail.py`, escrito en su propio commit y no copiado tal cual: el original importa los puertos de envíos del monitor, que este módulo no tiene. Su fila dice «adaptado» y su «Local» es el archivo nuevo al entrar.
- **Sacadas a otra ruta (F7):** de `frontend/src/map/newsLayers.ts` y su prueba solo se trajeron `isOnVisibleSide` y `calloutPlacement` (el lado visible del globo y el acomodo de la ficha junto a su punto), con sus pruebas, a `frontend/src/map/callout.ts` y `callout.test.ts`. Las funciones y las pruebas llegaron sin cambios en su propio commit; el resto de ese archivo son capas de noticias. Sus filas dicen «adaptado» y su «Local» es el archivo nuevo al entrar.

- **Reportes de casos (F7, 02/12/2026, ADR-0005):** del reporte del monitor (su ADR-0018) llegaron sin cambios y en su propio commit `templates/report.css` y las fuentes de `fonts/` (Noto Sans, Barlow y Orbitron, con sus licencias y su manifiesto). El PDF del caso las usa tal cual; lo propio va en archivos nuevos (`case-report.css`, `case_report.html.j2`). No se copiaron `report.html.j2`, `report-web.css` ni `report-web.js` (son de noticias: dona, categorías, medios). Tampoco `static_map.py`: usa PostGIS, y el mapa del caso se dibuja en Python (`track_map.py`). Se escribieron adaptados, sin pasar por una copia idéntica (como `composio_mail.py`: el original importa piezas de noticias que este módulo no tiene), `labels.py`, `render.py`, `README.md`, `__init__.py`, la red de la portada de `oraculo.py` (en `cover.py`) y `frontend/src/hooks/useDownloads.ts`; sus filas dicen «adaptado» y qué cambió. MapLibre GL 6.14.0 (`vendor/`, BSD-3) no es del monitor: su origen y su SHA-256 están en `vendor/README.md`.

### Sustitución de IP internas

Benji pidió que ninguna IP interna quede en el repositorio. Once archivos traían IP de la red de Oráculo en ejemplos, pruebas y comentarios. Antes del primer commit se cambiaron por IP reservadas para documentación (RFC 5737), y no se tocó nada más:

```bash
sed -i -e 's/172\.25\.18\.234/192.0.2.10/g' -e 's/10\.244\.214\.144/192.0.2.20/g' \
       -e 's/192\.168\.0\.42/192.0.2.30/g' -e 's/10\.244\.0\.7/198.51.100.7/g' \
       -e 's/192\.168\.0\.50/198.51.100.50/g' <archivos>
```

Para comprobarlo, aplica ese `sed` al blob de origen y obtendrás exactamente la huella «Local».

### Qué no se copió y por qué

| Del monitor | Por qué no |
|---|---|
| `frontend/src/App.tsx` | Es la aplicación de noticias. El módulo tiene la suya |
| `frontend/src/map/newsLayers.ts`, `map/muro/` (salvo `geometry.ts`) | Capas de noticias y el muro de casos. `radar/dome.ts` sí usa `muro/geometry.ts` |
| `components/Explore/format.ts`, `store/explorer.ts` | Los arrastran las piezas de acceso, pero dependen de búsquedas, conceptos y regiones. Se recortan las importaciones |
| `backend/app/main.py`, `core/config.py`, `api/v1/__init__.py` | Arman todo el monitor: conceptos, proveedores, envíos y Celery. El módulo escribe los suyos |
| `backend/alembic/versions/` | Crean el esquema de noticias. El módulo tiene su propia migración 0001 |
| `adapters/health/celery_probe.py` | El módulo no tiene worker |
| `tests/integration/test_access_rls.py` | Depende de búsquedas y envíos programados |
| `nginx/encabezados-reporte.conf` | Es de los reportes PDF |
| `.env`, `backups/`, `data/`, `geodata/` | Secretos y datos. Los geodatos del mapa base se copian con `make geo-copiar`, fuera del repositorio |

### Piezas copiadas que cambiaron de uso (29/11/2026)

Ninguna cambió: siguen idénticas y `make verificar-copia` las compara igual.

- `frontend/src/components/Explore/useIdleSpin.ts` (y su prueba) ya no se usa. El globo de «Localizar» decide solo cuándo vuelve a girar (a los 8 s sin zona a la vista; viendo una zona, tras 30 s sin tocar nada; nunca con una ficha abierta), en `components/Locate/idleSpin.ts`, que usa `components/Locate/LocateGlobe.tsx`.
- `frontend/src/map/radar/dome.ts`: la cúpula sobre México ya no se dibuja al buscar; solo se usan su velocidad del haz (`BEAM_SPEED_RAD_S`) y, desde el 02/12/2026, sus cuentas sobre la esfera (`angularDistance`, `destination`, `EARTH_RADIUS_M`) para las órbitas de `radar/satellites.ts`. La torre de `radar/antenna.ts` proyecta con la misma fórmula, escrita en su propio shader.
- `frontend/src/map/radar/shell.ts`: la esfera «Todo el mundo» del monitor es ahora el radar de la búsqueda. Desde el 02/12/2026, `radar/satellites.ts` usa su aparición y disolución (`shellEnvelope`, `DISSOLVE_S`), su punto sobre la esfera y su distancia de la cámara, para entrar y salir junto con ella.

### Archivos

| Archivo | Origen | Local | Estado | Adaptación |
|---|---|---|---|---|
| `.editorconfig` | `58788ae2561a` | `58788ae2561a` | idéntico | |
| `.gitattributes` | `a447828ca80a` | `a447828ca80a` | idéntico | |
| `.gitignore` | `7715fff10cec` | `7715fff10cec` | idéntico | F0, commit 2: geodata/ completo, secretos sueltos y respuestas crudas de las fuentes; sin rutas de reportes de noticias |
| `.pre-commit-config.yaml` | `4eb4d0eb9f57` | `4eb4d0eb9f57` | idéntico | F7: MapLibre (`backend/app/adapters/reports/vendor/`, ADR-0005) queda fuera del tope de 1 MB y de los hooks que reescriben espacios y finales de línea: va sin cambios, con su SHA-256 en el manifiesto |
| `Makefile` | `b9c6fcc5da9f` | `b9c6fcc5da9f` | idéntico | F0, commit 2: sin Celery, geodatos de INEGI ni comandos de noticias; agrega geo-copiar y verificar-copia |
| `backend/alembic.ini` | `f202f0afde74` | `f202f0afde74` | idéntico | |
| `backend/alembic/env.py` | `caec4568c342` | `caec4568c342` | idéntico | |
| `backend/alembic/script.py.mako` | `d1e3a8f77af5` | `d1e3a8f77af5` | idéntico | |
| `backend/app/__init__.py` | `f68205b24703` | `f68205b24703` | idéntico |  F1: docstring del módulo (sin worker) |
| `backend/app/adapters/__init__.py` | `39ba3c8efd93` | `39ba3c8efd93` | idéntico | |
| `backend/app/adapters/cache/__init__.py` | `407690fd82cc` | `407690fd82cc` | idéntico | |
| `backend/app/adapters/cache/redis_sessions.py` | `c6c084fe3df4` | `c6c084fe3df4` | idéntico | F0, commit 4: prefijo de llaves `localizador:` en vez de `monitor:` (sesiones, ingresos y freno de intentos) |
| `backend/app/adapters/delivery/composio_channels.py` | `ecb1e85e2c74` | `0813136a5f9c` | adaptado | F6: en `backend/app/adapters/mail/composio_mail.py`. Solo `ComposioEmailSender` (sin conexión de cuentas ni WhatsApp), con una sola cuenta fija, errores como `MailSendError` y el destinatario tapado en el log. Herramienta, argumentos y reintentables, iguales. 02/12/2026 (reporte PDF de las automáticas): vuelve el adjunto del monitor (`attachment` con la ruta del archivo y el cliente de `build_composio_client`, que solo sube de una carpeta propia); el PDF llega en bytes, se escribe en una subcarpeta temporal y se borra al terminar el envío. 13/12/2026 (Benji: el reporte también en HTML): `attachments` es una lista; con uno va la ruta como antes y con varios la lista de rutas (Outlook y Gmail en Composio aceptan «a single file or a list of files»), todos en la misma subcarpeta |
| `backend/app/adapters/health/__init__.py` | `d8f6324246da` | `d8f6324246da` | idéntico | |
| `backend/app/adapters/health/app_probe.py` | `58c43f7be32e` | `58c43f7be32e` | idéntico | |
| `backend/app/adapters/health/postgres_probe.py` | `0cacae6651b0` | `0cacae6651b0` | idéntico | F0, commit 2: no exige PostGIS, pg_trgm ni unaccent (el módulo no los usa) |
| `backend/app/adapters/health/redis_probe.py` | `3c1a6c56d77b` | `3c1a6c56d77b` | idéntico | |
| `backend/app/adapters/persistence/__init__.py` | `4eb92521f9db` | `4eb92521f9db` | idéntico | |
| `backend/app/adapters/persistence/access_repository.py` | `c9238f9a3efd` | `c9238f9a3efd` | idéntico | F0, commit 4: al borrar a una persona ya no apaga envíos programados (el módulo no tiene `delivery_schedules`) |
| `backend/app/adapters/persistence/access_scope.py` | `4081aaa1279c` | `4081aaa1279c` | idéntico | |
| `backend/app/adapters/persistence/audit_trail_repository.py` | `1f3002d3b739` | `1f3002d3b739` | idéntico | |
| `backend/app/adapters/reports/README.md` | `82bf22acc46a` | `504c2f25bfcd` | adaptado | F7 (ADR-0005): la misma tabla de qué hace cada archivo, con los del reporte de casos (PDF, HTML interactivo, mapa en SVG, MapLibre en `vendor/`) |
| `backend/app/adapters/reports/__init__.py` | `c741d048937b` | `9289c54039c4` | adaptado | F7 (ADR-0005): la línea dice «carpeta o consulta» en vez de «búsqueda» |
| `backend/app/adapters/reports/fonts/LICENSE-Barlow.txt` | `4877e0c1b66f` | `4877e0c1b66f` | idéntico | |
| `backend/app/adapters/reports/fonts/NotoSans-Bold.ttf` | `1df075a380fc` | `1df075a380fc` | idéntico | |
| `backend/app/adapters/reports/fonts/NotoSans-Regular.ttf` | `478c558ea716` | `478c558ea716` | idéntico | |
| `backend/app/adapters/reports/fonts/OFL.txt` | `cee9892f9f0c` | `cee9892f9f0c` | idéntico | |
| `backend/app/adapters/reports/fonts/README.md` | `38c1d0e58b71` | `38c1d0e58b71` | idéntico | |
| `backend/app/adapters/reports/fonts/barlow-latin-400-italic.woff2` | `7a306c56f630` | `7a306c56f630` | idéntico | |
| `backend/app/adapters/reports/fonts/barlow-latin-400-normal.woff2` | `b0a8ad37ac45` | `b0a8ad37ac45` | idéntico | |
| `backend/app/adapters/reports/fonts/barlow-latin-600-normal.woff2` | `4b52ddd4836b` | `4b52ddd4836b` | idéntico | |
| `backend/app/adapters/reports/fonts/barlow-latin-700-normal.woff2` | `2d797dd8b35d` | `2d797dd8b35d` | idéntico | |
| `backend/app/adapters/reports/fonts/barlow-semi-condensed-latin-600-normal.woff2` | `f158417e9207` | `f158417e9207` | idéntico | |
| `backend/app/adapters/reports/fonts/barlow-semi-condensed-latin-700-normal.woff2` | `fb958c8c20a0` | `fb958c8c20a0` | idéntico | |
| `backend/app/adapters/reports/fonts/orbitron-400.woff2` | `9320ca80be2f` | `9320ca80be2f` | idéntico | |
| `backend/app/adapters/reports/fonts/orbitron-700.woff2` | `ee6acc5ad534` | `ee6acc5ad534` | idéntico | |
| `backend/app/adapters/reports/labels.py` | `1463ad0061b5` | `2881e2ae36d5` | adaptado | F7 (ADR-0005): `mexico_datetime` y `mexico_time` iguales; en vez de nivel, precisión y proveedor de noticias, compañía, estado de la consulta, segundos, distancia, velocidad, lapso, coordenadas y número con espacios. 03/12/2026 (QA): la velocidad lleva un decimal debajo de 100 km/h, como la pantalla (`formatSpeed`) |
| `backend/app/adapters/reports/oraculo.py` | `663ed03883f6` | `a28bba14b5f4` | adaptado | F7 (ADR-0005): en `backend/app/adapters/reports/cover.py`, solo `network_svg` (la red de la portada), con uno de cada cinco nodos en esmeralda. Lo demás (dona, categorías, hechos) es de noticias |
| `backend/app/adapters/reports/render.py` | `214976ad5850` | `f35963f5b54d` | adaptado | F7 (ADR-0005): el mismo Jinja con autoescape, las mismas fuentes locales y WeasyPrint sin internet (ahora `file:` y `data:`, por la foto del equipo). La plantilla es `case_report.html.j2` con `case-report.css`; la vista en pantalla del monitor pasa a un HTML interactivo de un solo archivo (`interactive.py`, que trae el `web_css` del monitor como `embed_fonts`). Sin CSV, GeoJSON ni mapa con PostGIS |
| `backend/app/adapters/reports/templates/report.css` | `bff833b9e7c0` | `bff833b9e7c0` | idéntico | |
| `backend/app/adapters/security/__init__.py` | `a6b7e6ec8741` | `a6b7e6ec8741` | idéntico | |
| `backend/app/adapters/security/qr.py` | `7d3539bbc4a2` | `7d3539bbc4a2` | idéntico | |
| `backend/app/adapters/security/secret_box.py` | `e5f7d28a7ebc` | `e5f7d28a7ebc` | idéntico | |
| `backend/app/api/__init__.py` | `9bd0e19a0a05` | `9bd0e19a0a05` | idéntico | |
| `backend/app/api/auth.py` | `af795f749f06` | `af795f749f06` | idéntico | F0, commit 4: sin `superuser_for_changes` (solo servía a conceptos y subdivisiones) |
| `backend/app/api/errors.py` | `cbb1a504c8d0` | `cbb1a504c8d0` | idéntico | |
| `backend/app/api/v1/access.py` | `bdb1c3946d78` | `bdb1c3946d78` | idéntico | |
| `backend/app/api/v1/app_config.py` | `cc630c3a96bc` | `0cbbeb66aca0` | IP sustituidas | |
| `backend/app/api/v1/auth.py` | `7aed524de4e7` | `7aed524de4e7` | idéntico | F0, commit 4: secciones `localizar` para todos y `accesos` para el superusuario |
| `backend/app/api/v1/health.py` | `de677159ba21` | `de677159ba21` | idéntico | |
| `backend/app/api/v1/schemas/__init__.py` | `f8f76729cc8f` | `f8f76729cc8f` | idéntico | |
| `backend/app/api/v1/schemas/health.py` | `32d5ac65dc70` | `32d5ac65dc70` | idéntico | |
| `backend/app/application/__init__.py` | `71d1a8acaf5a` | `71d1a8acaf5a` | idéntico | |
| `backend/app/application/audit.py` | `9b68c2ee233a` | `9b68c2ee233a` | idéntico | F0, commit 4: sin las acciones ni la foto de conceptos, búsquedas, reportes y horarios |
| `backend/app/application/clock.py` | `df73818f178a` | `df73818f178a` | idéntico | |
| `backend/app/application/ports/__init__.py` | `15c1b499d4cb` | `15c1b499d4cb` | idéntico | |
| `backend/app/application/ports/access.py` | `278b2f466d7e` | `278b2f466d7e` | idéntico | F0, commit 4: docstring de `delete_user` sin envíos programados |
| `backend/app/application/ports/audit_trail.py` | `79082f75adee` | `79082f75adee` | idéntico | |
| `backend/app/application/ports/health.py` | `c152affa2c7f` | `c152affa2c7f` | idéntico | |
| `backend/app/application/use_cases/__init__.py` | `0d86e5217f89` | `0d86e5217f89` | idéntico | |
| `backend/app/application/use_cases/access.py` | `2997dbcbdbd3` | `2997dbcbdbd3` | idéntico | |
| `backend/app/application/use_cases/audit_trail.py` | `6541b40b7988` | `6541b40b7988` | idéntico | |
| `backend/app/application/use_cases/check_health.py` | `d0c222d43f08` | `d0c222d43f08` | idéntico | |
| `backend/app/application/use_cases/login.py` | `28277de9e561` | `28277de9e561` | idéntico | |
| `backend/app/core/__init__.py` | `704af0cffb31` | `704af0cffb31` | idéntico | |
| `backend/app/core/logging.py` | `8283f95ba707` | `8283f95ba707` | idéntico | F3: httpx2 en WARNING, porque su log de cada petición llevaría la URL con el token y el número |
| `backend/app/domain/__init__.py` | `16ffd9086831` | `16ffd9086831` | idéntico | |
| `backend/app/domain/access.py` | `3299e5f9d9ee` | `3299e5f9d9ee` | idéntico | |
| `backend/app/domain/audit_trail.py` | `6d8fd4303770` | `6d8fd4303770` | idéntico | F7 (QA, 03/12/2026): «Búsquedas» suma `automatic_lookup` y `team_lookups` (sin ellas salía siempre vacío); prueba en `tests/unit/application/test_audit_groups.py` |
| `backend/app/domain/credentials.py` | `8cb43edcff49` | `8cb43edcff49` | idéntico |  F1: nombre en Authenticator «Oráculo Localizador» |
| `backend/app/domain/errors.py` | `fb0cbc2daa66` | `fb0cbc2daa66` | idéntico | |
| `backend/app/domain/health.py` | `55862a04fa6d` | `55862a04fa6d` | idéntico | |
| `backend/app/domain/schedule.py` | `dd8fb69960cf` | `dd8fb69960cf` | idéntico | |
| `backend/pyproject.toml` | `5a376239b3ac` | `5a376239b3ac` | idéntico | F0, commit 2: nombre propio; sin Celery, IA, extracción, PDF ni RSS. F6: `composio` (correo de las búsquedas automáticas) |
| `backend/tests/__init__.py` | `01115a388431` | `01115a388431` | idéntico | |
| `backend/tests/conftest.py` | `f54ef4b17ffe` | `f54ef4b17ffe` | idéntico | |
| `backend/tests/integration/__init__.py` | `28f19ad18d96` | `28f19ad18d96` | idéntico | |
| `backend/tests/integration/conftest.py` | `f9f99f157001` | `f9f99f157001` | idéntico | |
| `backend/tests/integration/test_audit_trail_repository.py` | `faa169fce1b8` | `337569b914b0` | IP sustituidas | |
| `backend/tests/integration/test_health_integration.py` | `4410a916fe4e` | `4410a916fe4e` | idéntico | F0, commit 4: sin las pruebas del worker y de `unaccent` (no se copiaron) |
| `backend/tests/unit/__init__.py` | `e80175665877` | `e80175665877` | idéntico | |
| `backend/tests/unit/api/__init__.py` | `e3b0c44298fc` | `e3b0c44298fc` | idéntico | |
| `backend/tests/unit/api/test_auth_endpoints.py` | `1ae03788ab92` | `1ae03788ab92` | idéntico | F0, commit 4: secciones del módulo; lo prohibido al usuario normal son las rutas de `/access` |
| `backend/tests/unit/api/test_health_endpoint.py` | `51b828a80111` | `51b828a80111` | idéntico | |
| `backend/tests/unit/application/__init__.py` | `e3b0c44298fc` | `e3b0c44298fc` | idéntico | |
| `backend/tests/unit/application/test_access_use_case.py` | `04349fb7be69` | `8f9379deb5ce` | IP sustituidas | |
| `backend/tests/unit/application/test_audit_trail_use_case.py` | `32eb790beaf2` | `32eb790beaf2` | idéntico | |
| `backend/tests/unit/application/test_check_health.py` | `1738c90f4c74` | `1738c90f4c74` | idéntico | |
| `backend/tests/unit/application/test_login_use_case.py` | `1188bfa912e9` | `ccf0336d02cd` | IP sustituidas | |
| `backend/tests/unit/core/__init__.py` | `e3b0c44298fc` | `e3b0c44298fc` | idéntico | |
| `backend/tests/unit/core/test_logging.py` | `40de34087c09` | `40de34087c09` | idéntico | |
| `backend/tests/unit/domain/__init__.py` | `e3b0c44298fc` | `e3b0c44298fc` | idéntico | |
| `backend/tests/unit/domain/test_access.py` | `f0ce04e036e2` | `f0ce04e036e2` | idéntico | |
| `backend/tests/unit/domain/test_audit_trail.py` | `a32f147e26c1` | `a32f147e26c1` | idéntico | |
| `backend/tests/unit/domain/test_schedule.py` | `d45eafe89e36` | `d45eafe89e36` | idéntico | |
| `backend/tests/unit/domain/test_credentials.py` | `7b310ca8cbac` | `7b310ca8cbac` | idéntico |  F1: el QR lleva «Oráculo Localizador» |
| `backend/tests/unit/fake_access.py` | `bf3141cea540` | `bf3141cea540` | idéntico | |
| `backend/tests/unit/test_adapters_health.py` | `5d5a4906fb9f` | `5d5a4906fb9f` | idéntico | F0, commit 4: sin las pruebas del revisor de Celery (no se copió) |
| `backend/tests/unit/test_security_adapters.py` | `45295772f26c` | `45295772f26c` | idéntico | |
| `backend/uv.lock` | `cc7255362303` | `cc7255362303` | idéntico | F0, commit 2: regenerado con uv lock: solo quita los paquetes que ya no se piden (ninguna versión cambió). F6: agrega `composio` 0.31 y lo que arrastra |
| `frontend/.prettierignore` | `a5b26b92bccd` | `a5b26b92bccd` | idéntico | |
| `frontend/.prettierrc.json` | `733f4d43cd40` | `733f4d43cd40` | idéntico | |
| `frontend/eslint.config.js` | `a80213dc4a8d` | `a80213dc4a8d` | idéntico | |
| `frontend/index.html` | `4db2eef94065` | `4db2eef94065` | idéntico | F0, commit 2: título del módulo. F4: `viewport-fit=cover` (la página llega a la muesca y la barra de abajo del teléfono; se respetan con `safe-area`) e `interactive-widget=resizes-content` (en Android el teclado encoge la página) |
| `frontend/package-lock.json` | `fc9e07091340` | `fc9e07091340` | idéntico | F0, commit 2: nombre del módulo (las versiones no cambian) |
| `frontend/package.json` | `a9067c5af842` | `a9067c5af842` | idéntico | F0, commit 2: nombre y descripción del módulo |
| `frontend/public/globo.svg` | `e72e507ac918` | `e72e507ac918` | idéntico | |
| `frontend/src/assets/brand/README.md` | `3a928252a27a` | `3a928252a27a` | idéntico | |
| `frontend/src/assets/brand/oraculo-icon.svg` | `2a412dba3c1f` | `2a412dba3c1f` | idéntico | |
| `frontend/src/assets/fonts/LICENSE-Exo2.txt` | `7644b74e0721` | `7644b74e0721` | idéntico | |
| `frontend/src/assets/fonts/LICENSE-Inter.txt` | `3b0a5fca3d17` | `3b0a5fca3d17` | idéntico | |
| `frontend/src/assets/fonts/LICENSE-MaterialIcons.txt` | `cfc7749b96f6` | `cfc7749b96f6` | idéntico | |
| `frontend/src/assets/fonts/README.md` | `3b93f6f59b40` | `3b93f6f59b40` | idéntico | |
| `frontend/src/assets/fonts/exo-2-latin-500-normal.woff2` | `78b3f89f9423` | `78b3f89f9423` | idéntico | |
| `frontend/src/assets/fonts/exo-2-latin-600-normal.woff2` | `fd2112e53440` | `fd2112e53440` | idéntico | |
| `frontend/src/assets/fonts/exo-2-latin-700-normal.woff2` | `96c87b1597ae` | `96c87b1597ae` | idéntico | |
| `frontend/src/assets/fonts/inter-latin-400-normal.woff2` | `8909904ab6c8` | `8909904ab6c8` | idéntico | |
| `frontend/src/assets/fonts/inter-latin-500-normal.woff2` | `f3779f1efccc` | `f3779f1efccc` | idéntico | |
| `frontend/src/assets/fonts/inter-latin-600-normal.woff2` | `f9a06e79cd3a` | `f9a06e79cd3a` | idéntico | |
| `frontend/src/assets/fonts/inter-latin-700-normal.woff2` | `6f56409fd3d6` | `6f56409fd3d6` | idéntico | |
| `frontend/src/assets/fonts/material-icons-v145.woff2` | `8265f6478639` | `8265f6478639` | idéntico | |
| `frontend/src/assets/fonts/orbitron-400.woff2` | `9320ca80be2f` | `9320ca80be2f` | idéntico | |
| `frontend/src/assets/fonts/orbitron-700.woff2` | `ee6acc5ad534` | `ee6acc5ad534` | idéntico | |
| `frontend/src/assets/fonts/roboto-300.woff2` | `299f10a52fe1` | `299f10a52fe1` | idéntico | |
| `frontend/src/assets/fonts/roboto-400.woff2` | `425c0713a817` | `425c0713a817` | idéntico | |
| `frontend/src/assets/fonts/roboto-500.woff2` | `5bcc3aa180e7` | `5bcc3aa180e7` | idéntico | |
| `frontend/src/components/Access/AccessPage.tsx` | `6468bcd368ea` | `6468bcd368ea` | idéntico | F0, commit 5: `formatMexicoCity` desde `ui/dates.ts`; F1: textos «monitor» → «localizador»; F6: el rol sin morado (superusuario en cian, usuario en gris), con la paleta del módulo; F7: pestaña «Búsquedas» (`TeamLookups`), las búsquedas de todas las personas para el superusuario (tres renglones: la vista, su opción y su rama); F7 (02/12/2026): la raíz lleva `.seccion-tactil`, para que en el celular todo lo que se toca mida 44 px (`styles/secciones-celular.css`) |
| `frontend/src/components/Access/ApiKeyRow.test.tsx` | `2701ddf137ff` | `2701ddf137ff` | idéntico | |
| `frontend/src/components/Access/ApiKeyRow.tsx` | `500e54ec2986` | `500e54ec2986` | idéntico | F7 (02/12/2026): la llave con `min-w-40` en lugar de `min-w-0`; en el celular se encogía hasta una letra por renglón y ahora baja a su propio renglón |
| `frontend/src/components/Access/AuditTrail.tsx` | `d4bb47554f04` | `d4bb47554f04` | idéntico | F0, commit 5: `formatMexicoCity` desde `ui/dates.ts`; F1: textos «monitor» → «localizador» |
| `frontend/src/components/Access/LoginSettings.tsx` | `2949408d9b2c` | `2949408d9b2c` | idéntico | |
| `frontend/src/components/Access/NewKeyNotice.tsx` | `2e625e8ea026` | `2e625e8ea026` | idéntico | |
| `frontend/src/components/Access/SecurityActions.tsx` | `bdd22e1a31bf` | `bdd22e1a31bf` | idéntico | |
| `frontend/src/components/Access/TemporaryPasswordNotice.tsx` | `8e9d9ae9c054` | `8e9d9ae9c054` | idéntico |  F1: textos «monitor» → «localizador» |
| `frontend/src/components/Access/UserForm.tsx` | `be714cb9a016` | `be714cb9a016` | idéntico | |
| `frontend/src/components/Access/UserKeys.tsx` | `2eaafb51d725` | `2eaafb51d725` | idéntico | F0, commit 5: `formatMexicoCity` desde `ui/dates.ts`; F1: textos «monitor» → «localizador» |
| `frontend/src/components/Access/auditText.test.ts` | `fb0c51ae7949` | `9ed0b8ac3d57` | IP sustituidas | F7 (QA, 03/12/2026): pruebas de las frases del localizador (casos, búsquedas automáticas, búsquedas del equipo y reportes) |
| `frontend/src/components/Access/auditText.ts` | `53c321952c4f` | `53c321952c4f` | idéntico |  F1: sin «El monitor automático» (aquí no existe); F6: el grupo «Acceso» en gris y no en morado, con la paleta del módulo; F7 (QA, 03/12/2026): frases de lo que registra el localizador (casos con su `nombre`, números de un caso, búsquedas automáticas, búsquedas del equipo y reportes), que salían como «Benjamín: automatic_lookup.deleted» |
| `frontend/src/components/Access/ownKey.ts` | `48da4e6517d9` | `48da4e6517d9` | idéntico | |
| `frontend/src/components/Auth/ChangePasswordDialog.tsx` | `54aa638244d8` | `54aa638244d8` | idéntico |  F1: textos «monitor» → «localizador» |
| `frontend/src/components/Auth/CodeField.tsx` | `4950434b03c3` | `4950434b03c3` | idéntico | |
| `frontend/src/components/Auth/EnrollStep.tsx` | `555f54c15c5c` | `555f54c15c5c` | idéntico |  F1: textos «monitor» → «localizador» |
| `frontend/src/components/Auth/GatewayNotice.tsx` | `dd74ce5d458f` | `dd74ce5d458f` | idéntico |  F1: textos «monitor» → «localizador» |
| `frontend/src/components/Auth/LoginScreen.tsx` | `a901edd838ac` | `a901edd838ac` | idéntico |  F1: textos «monitor» → «localizador» |
| `frontend/src/components/Auth/PasswordField.tsx` | `00c51d79ff14` | `00c51d79ff14` | idéntico | |
| `frontend/src/components/Auth/UserCapsule.tsx` | `3c9937ed53e0` | `3c9937ed53e0` | idéntico | |
| `frontend/src/components/ConfirmDelete.test.tsx` | `49a0b6b93af4` | `49a0b6b93af4` | idéntico | F7 (QA, 03/12/2026): pruebas del foco y de Esc al confirmar; 04/12/2026: el foco va a «Sí, eliminar» |
| `frontend/src/components/ConfirmDelete.tsx` | `84afe75e0f88` | `84afe75e0f88` | idéntico | F7 (QA, 03/12/2026): al preguntar, el foco va a «Cancelar»; Esc cancela sin cerrar la ventana de afuera (`preventDefault`) y al cancelar el foco regresa al botón inicial. 04/12/2026 (Benji: «que Enter ya da por hecho que es aprobar»): el foco va a «Sí, eliminar», así Enter confirma |
| `frontend/src/components/Deliveries/Modal.tsx` | `bee23ea82297` | `bee23ea82297` | idéntico | F7 (QA, 03/12/2026): el foco entra a la ventana solo al abrir y si ningún campo de adentro lo tomó con `autoFocus`; el `onClose` más reciente va en una referencia, así que volver a dibujarla no mueve el foco. Esc no la cierra si un control de adentro (selector de hora, calendario, lista) ya la usó para cerrarse él (`preventDefault`). 04/12/2026: `onEnter` opcional, la acción principal con Enter (foco en la ventana, en su texto o perdido; no en un botón ni en un campo) |
| `frontend/src/components/Deliveries/schedule.ts` | `302cdf67bbc8` | `302cdf67bbc8` | idéntico | |
| `frontend/src/components/Explore/GraphicsBoundary.tsx` | `af538366d8be` | `af538366d8be` | idéntico | |
| `frontend/src/components/Explore/PhoneSheet.tsx` | `59e4af9e167a` | `59e4af9e167a` | idéntico | F4: de hoja que se abre y se cierra a hoja fija con tres alturas (baja, media y alta), como en las aplicaciones de mapas; sube con el teclado, avisa cuánto tapa para centrar el globo y se arrastra también desde el contenido. Estilos propios en `styles/localizador.css` (`.hoja-localizar`) |
| `frontend/src/components/Explore/ui.ts` | `edf71feb5cce` | `edf71feb5cce` | idéntico | |
| `frontend/src/components/Explore/useIdleSpin.test.ts` | `6250f2a60500` | `6250f2a60500` | idéntico |  F1: store del globo y prueba de la consulta nueva |
| `frontend/src/components/Explore/useIdleSpin.ts` | `7aff9dc61c30` | `7aff9dc61c30` | idéntico |  F1: usa el store del globo; «consulta nueva» = sin ubicación elegida |
| `frontend/src/components/GeoExplorer/EarthToggle.tsx` | `181a2de10e69` | `181a2de10e69` | idéntico | |
| `frontend/src/components/Space/Constellation.tsx` | `35cf15f3a3bd` | `35cf15f3a3bd` | idéntico | F6 (14/12/2026): reposo tras 10 s sin uso (`store/rest.ts`, Benji); el mismo cambio va en el monitor: la constelación se detiene y sigue al despertar |
| `frontend/src/components/Space/SpaceBackground.tsx` | `349e4d97de84` | `349e4d97de84` | idéntico | F6 (14/12/2026): reposo tras 10 s sin uso (`store/rest.ts`, Benji); el mismo cambio va en el monitor: la deriva de las estrellas se detiene y sigue donde iba; 18/12/2026: suelta su contexto 3D al recargar o salir (`map/gpu.ts`, Benji: «que el globo SIEMPRE se vea») |
| `frontend/src/components/UndoToast.tsx` | `1e7c27365514` | `1e7c27365514` | idéntico | |
| `frontend/src/components/ui/CountUp.tsx` | `ac5045635a92` | `ac5045635a92` | idéntico | |
| `frontend/src/components/ui/DecodeText.test.tsx` | `592aa3950340` | `592aa3950340` | idéntico | |
| `frontend/src/components/ui/DecodeText.tsx` | `8e706c214748` | `8e706c214748` | idéntico | |
| `frontend/src/components/ui/Heartbeat.tsx` | `7a17e7678e2f` | `7a17e7678e2f` | idéntico | |
| `frontend/src/components/ui/HudButton.tsx` | `a6baf28e810c` | `a6baf28e810c` | idéntico | |
| `frontend/src/components/ui/HudChip.tsx` | `cd404433fbe1` | `cd404433fbe1` | idéntico | |
| `frontend/src/components/ui/HudDatePicker.test.tsx` | `d1425bfe0b3f` | `d1425bfe0b3f` | idéntico | F6 (11/12/2026): se trajo sin cambios el diff de `monitor-noticias@8aac4e3` (elegir mes y año de un toque; Benji) |
| `frontend/src/components/ui/HudDatePicker.tsx` | `6e250ba98134` | `6e250ba98134` | idéntico | F6 (11/12/2026): se trajo sin cambios el diff de `monitor-noticias@8aac4e3` (elegir mes y año de un toque; Benji) |
| `frontend/src/components/ui/HudDock.test.tsx` | `4621e68ac8ff` | `28dd35307c62` | IP sustituidas | |
| `frontend/src/components/ui/HudDock.tsx` | `97d6cb8ada2e` | `97d6cb8ada2e` | idéntico | F4: `children` para botones propios de la pantalla entre las secciones y «Salir» («Historial» de Localizar) |
| `frontend/src/components/ui/HudPanel.tsx` | `1244f2a269b8` | `1244f2a269b8` | idéntico | |
| `frontend/src/components/ui/HudSegmented.tsx` | `5bef95c6509a` | `5bef95c6509a` | idéntico | F7 (03/12/2026): `renderOption` opcional para dibujar otra cosa en cada botón (los logos de las compañías en `CarrierPicker`); sin él se ve igual que en el monitor |
| `frontend/src/components/ui/HudSelect.test.tsx` | `3eaf99762674` | `3eaf99762674` | idéntico | F7 (04/12/2026): una prueba más, la de `renderOption` (abajo); las del monitor, sin cambios |
| `frontend/src/components/ui/HudSelect.tsx` | `107d6f27ed80` | `107d6f27ed80` | idéntico | F7 (04/12/2026): `renderOption` opcional para dibujar otra cosa en el campo y en cada opción (la cuenta de color de cada número en «Cámara:» del trayecto); el nombre y la búsqueda al escribir siguen siendo `label`. Sin él se ve igual que en el monitor |
| `frontend/src/components/ui/HudSwitch.tsx` | `d31399de09e5` | `d31399de09e5` | idéntico | |
| `frontend/src/components/ui/HudTabs.tsx` | `7762b8306bcc` | `7762b8306bcc` | idéntico | |
| `frontend/src/components/ui/Icon.test.tsx` | `2156368d4c9f` | `2156368d4c9f` | idéntico | |
| `frontend/src/components/ui/Icon.tsx` | `fd888f7f30ba` | `fd888f7f30ba` | idéntico | F4: siete íconos más (`content_copy`, `content_paste`, `directions`, `my_location`, `refresh`, `share`, `zoom_out_map`), revisados en la letra autoalojada |
| `frontend/src/components/ui/README.md` | `75e2b3883315` | `75e2b3883315` | idéntico | F7 (03/12/2026): sección «Propias del localizador» al final (`CarrierLogo`, `CarrierPicker`) |
| `frontend/src/components/ui/SectionHeading.tsx` | `aff4db30a967` | `aff4db30a967` | idéntico | |
| `frontend/src/components/ui/Sparkline.tsx` | `dc659f7b2c5a` | `dc659f7b2c5a` | idéntico | |
| `frontend/src/config/api.test.ts` | `a74fa6cab3aa` | `a74fa6cab3aa` | idéntico | |
| `frontend/src/config/api.ts` | `e2cbc4c9cbbf` | `e2cbc4c9cbbf` | idéntico | |
| `frontend/src/hooks/useAccess.ts` | `c34127516fca` | `c34127516fca` | idéntico | |
| `frontend/src/hooks/useAppConfig.ts` | `3047ebee4e81` | `3047ebee4e81` | idéntico | |
| `frontend/src/hooks/useAuth.ts` | `90e3661be3a8` | `90e3661be3a8` | idéntico | F0, commit 5: al cambiar de persona ya no vacía el store de Explorar (no se copió); F1: al cambiar de persona quita la ubicación del globo; F4: también vacía el historial de consultas de la sesión |
| `frontend/src/hooks/useDownloads.ts` | `fdcefe295b13` | `bdad77efb65a` | adaptado | F7 (ADR-0005): `saveFile` igual; en vez de las descargas de una búsqueda (PDF, CSV, GeoJSON, imprimir), `useReportDownload` pide el reporte de una carpeta o de una consulta en PDF o HTML |
| `frontend/src/hooks/useMediaQuery.test.ts` | `1e11d59a0417` | `1e11d59a0417` | idéntico | |
| `frontend/src/hooks/useMediaQuery.ts` | `31661f7db28a` | `31661f7db28a` | idéntico | |
| `frontend/src/main.tsx` | `0afaabe38d18` | `0afaabe38d18` | idéntico | F4: carga `styles/localizador.css` (lo propio del módulo) después de las hojas copiadas; F6 (14/12/2026): reposo tras 10 s sin uso (`store/rest.ts`, Benji); el mismo cambio va en el monitor: arranca `startRestWatch()` |
| `frontend/src/map/attribution.test.ts` | `1757de78b1b7` | `1757de78b1b7` | idéntico | |
| `frontend/src/map/attribution.ts` | `27ca8ae9d38c` | `27ca8ae9d38c` | idéntico | |
| `frontend/src/map/flight.test.ts` | `10c035c632d1` | `10c035c632d1` | idéntico | |
| `frontend/src/map/flight.ts` | `1da33df3b7af` | `1da33df3b7af` | idéntico | |
| `frontend/src/map/framing.test.ts` | `92873a89088f` | `92873a89088f` | idéntico | |
| `frontend/src/map/framing.ts` | `928d506bcdbe` | `928d506bcdbe` | idéntico | |
| `frontend/src/map/motion.test.ts` | `16a5f52e0b83` | `16a5f52e0b83` | idéntico | |
| `frontend/src/map/motion.ts` | `49c272a051cf` | `49c272a051cf` | idéntico | |
| `frontend/src/map/muro/geometry.ts` | `27fc1a4cb7b2` | `27fc1a4cb7b2` | idéntico | |
| `frontend/src/map/newsLayers.test.ts` | `89f202767169` | `8b06a7daac97` | adaptado | F7: en `frontend/src/map/callout.test.ts`, solo «lado visible del globo» y «acomodo de la ficha», sin cambios. Después, una prueba del margen de los paneles |
| `frontend/src/map/newsLayers.ts` | `79270a244c10` | `2e4cd66a7786` | adaptado | F7: en `frontend/src/map/callout.ts`, solo `isOnVisibleSide` y `calloutPlacement`, sin cambios. Después, `calloutPlacement` respeta lo que tapan los paneles de la izquierda (`viewport.left`) |
| `frontend/src/map/radar/README.md` | `41977857adb3` | `41977857adb3` | idéntico | F7: filas y uso de `antenna.ts` y `satellites.ts` (piezas propias del localizador) y qué revisar de ellas al actualizar maplibre-gl |
| `frontend/src/map/radar/dome.test.ts` | `4b127a957ae2` | `4b127a957ae2` | idéntico | |
| `frontend/src/map/radar/dome.ts` | `962aa33c7b23` | `962aa33c7b23` | idéntico | |
| `frontend/src/map/radar/gl.ts` | `6ff685111d69` | `6ff685111d69` | idéntico | |
| `frontend/src/map/radar/shaders.test.ts` | `ab2072be877a` | `ab2072be877a` | idéntico | |
| `frontend/src/map/radar/shell.test.ts` | `167e8576d5ec` | `167e8576d5ec` | idéntico | |
| `frontend/src/map/radar/shell.ts` | `04851a195c62` | `04851a195c62` | idéntico | F6 (14/12/2026): reposo tras 10 s sin uso (`store/rest.ts`, Benji); el mismo cambio va en el monitor: el radar no pide cuadros en reposo |
| `frontend/src/map/setup.ts` | `056080c1df55` | `056080c1df55` | idéntico | |
| `frontend/src/map/space.test.ts` | `38f4623ddf4a` | `38f4623ddf4a` | idéntico | |
| `frontend/src/map/space.ts` | `d97154217551` | `d97154217551` | idéntico | |
| `frontend/src/map/spin.test.ts` | `43948bdef9f4` | `43948bdef9f4` | idéntico | |
| `frontend/src/map/spin.ts` | `5016991f7e42` | `5016991f7e42` | idéntico | |
| `frontend/src/map/style.test.ts` | `71be73a354c8` | `71be73a354c8` | idéntico | F7: prueba de que las localidades ya no pintan puntos |
| `frontend/src/map/style.ts` | `868e1402d35e` | `868e1402d35e` | idéntico | F7: países, estados y municipios en dorado muy tenue en vez de gris, azul y violeta (al jefe de Benji no le gustó el morado), con menos opacidad en líneas y rellenos; localidades sin punto visible (solo área de tacto invisible para el nombre), porque se confundían con las consultas |
| `frontend/src/map/workers.test.ts` | `4cb740c03154` | `4cb740c03154` | idéntico | |
| `frontend/src/map/workers.ts` | `0f56c95aa9f9` | `0f56c95aa9f9` | idéntico | |
| `frontend/src/services/access.test.ts` | `f53f5cb9de41` | `5142959add46` | IP sustituidas | F0, commit 5: la persona de prueba tiene la sección `localizar` |
| `frontend/src/services/access.ts` | `976e459377b5` | `976e459377b5` | idéntico | |
| `frontend/src/services/appConfig.test.ts` | `062531846f8d` | `3e65c030eccb` | IP sustituidas | |
| `frontend/src/services/appConfig.ts` | `5a7d557d7eab` | `a52ef88a85ff` | IP sustituidas | |
| `frontend/src/services/auth.ts` | `281692a8f15f` | `281692a8f15f` | idéntico | F0, commit 5: secciones `localizar` y `accesos` |
| `frontend/src/services/http.test.ts` | `5380ca4b6463` | `5380ca4b6463` | idéntico | |
| `frontend/src/services/http.ts` | `f51b2d9dbae6` | `f51b2d9dbae6` | idéntico |  F1: evento `localizador:sesion-terminada`; F7: `requestFile` también manda un cuerpo JSON (los reportes de casos piden con POST y el id en el cuerpo, ADR-0005) |
| `frontend/src/store/camera.ts` | `6e6f6e77d795` | `6e6f6e77d795` | idéntico | |
| `frontend/src/styles/hud.css` | `aac3dc713dad` | `aac3dc713dad` | idéntico | F6 (11/12/2026): se trajo sin cambios el diff de `monitor-noticias@8aac4e3` (elegir mes y año de un toque; Benji) |
| `frontend/src/styles/index.css` | `fd8634449805` | `fd8634449805` | idéntico | F6 (14/12/2026): reposo tras 10 s sin uso (`store/rest.ts`, Benji); el mismo cambio va en el monitor: `:root[data-reposo]` pausa toda animación de CSS |
| `frontend/src/styles/mando.css` | `f73af9a29d82` | `f73af9a29d82` | idéntico | |
| `frontend/src/ui/calendar.test.ts` | `f8d4653b8a10` | `f8d4653b8a10` | idéntico | F6 (11/12/2026): se trajo sin cambios el diff de `monitor-noticias@8aac4e3` (elegir mes y año de un toque; Benji) |
| `frontend/src/ui/calendar.ts` | `fbbf587de854` | `fbbf587de854` | idéntico | F6 (11/12/2026): se trajo sin cambios el diff de `monitor-noticias@8aac4e3` (elegir mes y año de un toque; Benji) |
| `frontend/src/ui/constellation.test.ts` | `7fd15d5d410b` | `7fd15d5d410b` | idéntico | |
| `frontend/src/ui/constellation.ts` | `999dfbfdb50c` | `999dfbfdb50c` | idéntico | |
| `frontend/src/ui/copyText.test.ts` | `73b2d6e96004` | `6addf4da2031` | IP sustituidas | |
| `frontend/src/ui/copyText.ts` | `dd8b126444c8` | `2c745c457794` | IP sustituidas | |
| `frontend/src/ui/motion.test.ts` | `a48a53f2a0ea` | `a48a53f2a0ea` | idéntico | |
| `frontend/src/ui/motion.ts` | `7d5abe9de428` | `7d5abe9de428` | idéntico | |
| `frontend/src/ui/select.test.ts` | `8244b48e96fb` | `8244b48e96fb` | idéntico | |
| `frontend/src/ui/select.ts` | `ee8ce2cf5468` | `ee8ce2cf5468` | idéntico | |
| `frontend/src/ui/sparkline.ts` | `83b8d3794ca6` | `83b8d3794ca6` | idéntico | |
| `frontend/tsconfig.app.json` | `543b7b96f860` | `543b7b96f860` | idéntico | |
| `frontend/tsconfig.json` | `e8d6f7b50828` | `e8d6f7b50828` | idéntico | |
| `frontend/tsconfig.node.json` | `6c362831a268` | `6c362831a268` | idéntico | |
| `frontend/vite.config.ts` | `5ff850d8689c` | `5ff850d8689c` | idéntico | F0, commit 2: puertos leídos del .env (5174, 8001, 8081); commit 5: puerto de nginx con valor por omisión (regla de ESLint); F7: el proxy de /tiles quita las cookies (con muchas cookies de localhost nginx respondía 400 y el globo quedaba sin mapa) |
| `nginx/README.md` | `c6756af9d646` | `c6756af9d646` | idéntico | F0, commit 2: reescrito para el nginx propio |
| `nginx/encabezados-seguridad.conf` | `f25e1e302fe2` | `f25e1e302fe2` | idéntico | F0, commit 2: renombrado a .template (se genera con los demás); sin otros cambios de reglas |
| `nginx/monitor-noticias.conf.template` | `e00a84538e5d` | `e00a84538e5d` | idéntico | F0, commit 2: renombrado a localizador.conf.template; sin /noticias/, sin rutas de 240 s ni vista de reporte; includes desde la carpeta generada. |
| `nginx/proxy-api.conf` | `cf29541cdbaa` | `cf29541cdbaa` | idéntico | F0, commit 2: renombrado a proxy-api.conf.template; el puerto de la API sale del .env |
| `scripts/dev/base_datos.sh` | `a02cf77898a0` | `a02cf77898a0` | idéntico | F0, commit 2: sin la excepción de PostGIS en el respaldo |
| `scripts/dev/comun.sh` | `620e75d161d9` | `620e75d161d9` | idéntico | F0, commit 2: carpetas y PostgreSQL propios (dueño postgres si se corre como root); genera los secretos vacíos de .env |
| `scripts/dev/instalar_wsl.sh` | `c6ccbcd42181` | `c6ccbcd42181` | idéntico | F0, commit 2: reescrito: sin PostGIS, geodatos ni reportes; directorio de datos propio con initdb |
| `scripts/dev/servicios.sh` | `df071f61eb15` | `df071f61eb15` | idéntico | F0, commit 2: reescrito: procesos propios (pg_ctl, redis-server, nginx), sin worker ni reloj |
