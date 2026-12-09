# CLAUDE.md — Reglas permanentes del proyecto `localizador`

> **Nombre provisional.** `localizador` es el nombre de trabajo de la carpeta y del repositorio mientras Benji elige el definitivo (ver `docs/ESPECIFICACION.md`, sección 15). Al cambiarlo, se actualiza aquí, en la especificación y en el slug de Oráculo en el mismo commit.

Lee este archivo al inicio de cada sesión. Aquí está **cómo** trabajamos.
**Qué** construimos está en `docs/ESPECIFICACION.md` (léelo completo antes de planear cualquier fase).
**Fase activa:** F5 (VM 111 «geolocalizacion» e integración con Oráculo), desde el 05/12/2026. El rediseño de «Casos», el reporte HTML igual que la pantalla y las vistas por persona salieron con el tag `v0.8.0` en `main` (ver `CHANGELOG.md`). F0 y F1 terminadas el 26/11/2026.
Si una petición puntual en el chat contradice algo de aquí, pregunta antes de actuar.

---

## 1. Contexto en 30 segundos

- Módulo de Oráculo que **ubica en el globo 3D** lo que devuelve un servicio REST interno. El analista escribe un identificador, el backend consulta el servicio y la pantalla vuela al punto y lo marca.
- Es **hermano del Monitor de Noticias** (`../monitor-noticias`): mismo stack, mismo globo, mismos botones, textos y estética. Las piezas visuales se **copian** del monitor (ADR-0001), no se reinventan.
- Se integra a Oráculo igual que el monitor: detrás del gateway, con una llave por persona (`Authorization: Bearer …`). El contrato está en `../monitor-noticias/docs/gateway-oraculo.md`.
- Usuarios finales: analistas, no programadores. La UI tiene que ser clara sin capacitación.
- Responsable del proyecto: **Benji**. Él revisa y aprueba. Aprende haciendo: primero ejecuta y observa, luego entiende el porqué. Explícale en español claro, con analogías cuando ayuden y sin jerga innecesaria.
- **Idioma**:
  - En español: toda la comunicación, documentación, docstrings, comentarios, mensajes de commit y textos de la UI.
  - En inglés, sin acentos ni ñ: los identificadores de código (variables, funciones, clases, tablas, columnas, endpoints), con la convención de cada lenguaje.

---

## 2. Flujo de trabajo obligatorio

1. **Inicio de fase.** Usa modo plan. Lee la fase en `docs/ESPECIFICACION.md` y presenta un plan con lo siguiente, luego **espera aprobación**:
   - archivos a crear o modificar,
   - decisiones a tomar,
   - riesgos,
   - cómo vas a verificar cada entregable.
2. **Tareas pequeñas.** Cada tarea termina con código, pruebas, documentación, verificación ejecutada y commit, en ese orden.
3. **Nada está "terminado" sin ejecutarse.** Muestra la salida real (tests, `curl`, conteos de la base, capturas de consola). Si algo no se pudo verificar, dilo explícitamente y explica por qué.
4. **Cierre de fase.** Detente y entrega:
   - qué se hizo,
   - comandos exactos para que Benji lo verifique por su cuenta,
   - decisiones tomadas (con su ADR si aplica),
   - pendientes y riesgos.

   No empieces la siguiente fase sin aprobación.
5. **Problemas de fondo.** Esto incluye una especificación contradictoria, un servicio interno que no responde como se documentó o una librería deprecada. Detente y presenta causa raíz, evidencia (salida real, link a la documentación), opciones con pros y contras, y tu recomendación. No improvises un parche silencioso.
6. **Antes de la primera consulta real al servicio interno**, muestra a Benji qué se va a consultar (fuente, identificador) y espera confirmación. Después muestra la respuesta cruda y la normalizada, lado a lado.
7. **No inventes APIs.** El formato crudo del servicio interno, sus parámetros y sus errores se confirman con una respuesta real o con su documentación. Si no puedes confirmarlo, márcalo como `# VERIFICAR:` y avísale a Benji.

---

## 3. Permisos

| Acción | Permiso |
|---|---|
| Leer archivos, correr tests y linters, comandos de solo lectura | Libre |
| Leer el código de `../monitor-noticias` para copiar piezas | Libre |
| **Modificar cualquier archivo de `../monitor-noticias`** | **Prohibido** (está en producción; ver ADR-0001) |
| Levantar y bajar los servicios de desarrollo (`make up` / `make down`) | Libre |
| Commits locales en la rama de trabajo (con lint y tests pasando) | Libre |
| `git push`, merge a `develop` o `main`, crear tags | Requiere aprobación |
| Borrar archivos o datos, migraciones destructivas | Requiere aprobación |
| Instalar dependencias que no estén en la especificación | Requiere aprobación (justifica por qué) |
| Llamadas reales al servicio interno fuera de los tests | Requiere aprobación (indica fuente e identificador) |
| Commitear secretos, `git push --force`, reescribir historial publicado | **Prohibido** |
| Desactivar, saltar o debilitar pruebas para que pasen | **Prohibido** |
| `# type: ignore`, `# noqa`, `eslint-disable` sin comentario que lo justifique | **Prohibido** |

---

## 4. Control de cambios (Git)

### 4.1 Ramas

- `main`: estable. Solo recibe merges de `develop` al cerrar una fase, con tag.
- `develop`: integración.
- Ramas de trabajo: `feat/f<N>-<descripcion-corta>`, `fix/<descripcion>`, `docs/<...>`, `chore/<...>`, `refactor/<...>`.
  - Ejemplo: `feat/f3-adaptador-servicio-interno`.

### 4.2 Mensajes de commit: Conventional Commits en español

```
<tipo>(<alcance>): <resumen en imperativo, minúsculas, máx. 72 caracteres, sin punto final>

<cuerpo: QUÉ cambió y POR QUÉ. El CÓMO ya lo dice el código.
Líneas de máx. 72 caracteres.>

Fase: F<N>
[Origen: monitor-noticias@<commit> <ruta>]
[BREAKING CHANGE: <descripción>]
```

**Tipos:** `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `perf`, `build`, `ci`.

**Alcances:** `sources`, `lookups`, `api`, `db`, `auth`, `frontend`, `globe`, `ui`, `infra`, `docs`.

**Reglas:**
- Un commit es un cambio lógico que compila y pasa las pruebas por sí solo.
- No mezcles un refactor con una funcionalidad nueva.
- Si el resumen necesita la palabra "y", probablemente son dos commits.
- El cuerpo es obligatorio en `feat`, `fix`, `refactor` y `perf`.
- **Una pieza copiada del monitor va en su propio commit**, sin cambios, con la línea `Origen:`. Las adaptaciones van en un commit aparte. Así el diff muestra qué es del monitor y qué es nuestro (ADR-0001).

**Ejemplo bueno (copia):**

```
feat(globe): copiar el globo y su movimiento desde el monitor

Trae setup, style, spin, flight, framing, motion y space sin cambios,
con sus pruebas, para que el globo se vea y se mueva igual que en
Noticias. Las adaptaciones van en el siguiente commit.

Fase: F1
Origen: monitor-noticias@a745797 frontend/src/map/
```

**Ejemplo bueno (fix):**

```
fix(sources): no pintar un punto cuando el servicio no trae coordenadas

El servicio interno responde 200 con lat y lng vacías cuando conoce el
identificador pero no su ubicación. Antes se convertían en 0,0 y el
globo volaba al Golfo de Guinea. Ahora la tarjeta dice «Sin
coordenadas» y no se pinta marcador.

Agrega prueba que reproduce el caso.

Fase: F3
```

**Ejemplos malos:** `cambios`, `fix`, `avance`, `wip`, `copié cosas del monitor y arreglé un bug`.

### 4.3 Versionado

- Al cerrar cada fase se crea el tag `v0.<N>.0` (con aprobación).
- `CHANGELOG.md` se actualiza en formato *Keep a Changelog*, en español.

---

## 5. Documentación del código

**Objetivo:** que alguien que nunca vio el proyecto entienda qué hace cada pieza y por qué existe.

- **Cada archivo** abre con un docstring o comentario que diga qué responsabilidad tiene, quién lo usa y qué **no** hace.
- **Cada función o clase pública** lleva docstring estilo Google, en español, con descripción, `Args`, `Returns` y `Raises`. Agrega un `Example` cuando el uso no sea obvio.
- **Los comentarios en línea explican el PORQUÉ**, no el qué.
  - Malo: `# incrementa i`.
  - Bueno: `# La fuente B tarda hasta 20 s en horas pico; con 10 s de espera se cortaban consultas válidas`.
- **Sin números mágicos.** Toda constante lleva nombre y un comentario de origen (documentación, decisión, medición).
- **Cada carpeta principal** tiene un `README.md` corto: qué hay ahí y cómo se usa.
- **Decisiones de arquitectura** van en `docs/adr/NNNN-titulo.md`, con las secciones Contexto, Decisión, Alternativas consideradas y Consecuencias.
- **La documentación se actualiza en el mismo commit** que el cambio de código que la vuelve obsoleta.
- **Piezas copiadas:** `docs/piezas-del-monitor.md` lleva el inventario (archivo, commit de origen, si se adaptó y por qué). Se actualiza en el mismo commit que copia o adapta una pieza.

**Ejemplo de docstring esperado:**

```python
async def locate(self, query: LookupQuery) -> Location | None:
    """Consulta una fuente interna y devuelve la ubicación normalizada.

    Hace un GET al servicio de la fuente con el identificador que escribió
    el analista y traduce la respuesta cruda al formato `Location`, que es
    el único que conoce el resto del sistema. Si la fuente conoce el
    identificador pero no trae coordenadas, devuelve la ubicación con
    `lat` y `lng` en `None`; nunca inventa un punto.

    Args:
        query: Identificador ya validado y fuente a consultar.

    Returns:
        La ubicación normalizada, o `None` si la fuente no conoce el
        identificador.

    Raises:
        SourceUnavailableError: Si la fuente no responde dentro del tiempo
            de espera o responde 5xx después de los reintentos.
        SourceAuthError: Si la fuente rechaza las credenciales del `.env`.
    """
```

---

## 6. Estándares de código

### 6.1 Backend (Python 3.12)

**Herramientas y tipado**
- Type hints obligatorios en todo el código.
- `ruff` para lint y formato.
- `mypy --strict` en `domain/` y `application/`.

**Arquitectura**
- Arquitectura hexagonal: las dependencias apuntan hacia adentro (`api` y `adapters` dependen de `application`, que depende de `domain`).
- `domain/` no importa nada de frameworks ni librerías externas.
- Sin lógica de negocio en routers ni en adaptadores.
- **El formato crudo del servicio interno solo existe dentro de su adaptador.** Fuera de `adapters/sources/` nadie conoce sus nombres de campo.
- Configuración solo con `pydantic-settings` desde variables de entorno. Nada hardcodeado (ni URLs, ni credenciales, ni tiempos de espera).

**Logs y errores**
- Logs estructurados en JSON, con `lookup_id` cuando aplique. Nunca `print`.
- **El identificador consultado nunca va en un log de texto libre ni en una URL nuestra**: solo en la bitácora de auditoría (sección 8).
- Excepciones de dominio propias. Los adaptadores traducen los errores externos (HTTP, timeouts) a esas excepciones.
- Llamadas externas con timeout explícito, reintentos con backoff exponencial y límite de concurrencia.

### 6.2 Frontend (TypeScript)

- `strict: true`, ESLint y Prettier, con la misma configuración que el monitor.
- Componentes pequeños, con una sola responsabilidad.
- Las llamadas HTTP viven en `src/services/`, nunca dentro de componentes.
- Estado global con Zustand; datos del servidor con TanStack Query.
- **Homologación:** antes de crear un botón, panel, selector, chip, ícono o texto, busca el equivalente en `src/components/ui/` (copiado del monitor). Si no existe, se copia del monitor; solo si tampoco existe allá se crea uno nuevo, con el mismo estilo y avisando a Benji.
- **Textos:** se reutilizan las frases del monitor para las mismas situaciones («Acceso denegado», «Tu acceso lo da Oráculo», estados de carga y de error). Las frases nuevas van en `src/ui/texts.ts` para revisarlas juntas.
- Rutas relativas siempre (`import.meta.env.BASE_URL`, `pageBase()`), para que la misma compilación sirva en la raíz y detrás del gateway.

### 6.3 Base de datos (PostgreSQL)

**Migraciones e índices**
- Cambios de esquema solo con migraciones Alembic. Nunca cambios manuales.
- Toda columna que se use para filtrar, unir o paginar lleva su índice **en la misma migración** que la crea.

**Consultas**
- Paginación por cursor (`WHERE id > :last_id ORDER BY id LIMIT :n`). **Nunca `OFFSET`.**
- Fechas en UTC (`timestamptz`); se muestran en `America/Mexico_City`.

---

## 7. Pruebas

- Toda la lógica de `domain/` y `application/` lleva pruebas unitarias. Cobertura mínima del 85% en esas capas.
- Los adaptadores de las fuentes se prueban con respuestas grabadas en `tests/fixtures/sources/`, usando `httpx2.MockTransport`. **Las pruebas nunca llaman al servicio interno.**
- Las respuestas grabadas se **anonimizan** antes de guardarse: identificadores y coordenadas de ejemplo, nunca datos reales de una consulta.
- Las pruebas de integración corren contra el PostgreSQL local de WSL, en una base de pruebas separada (`localizador_test`), nunca contra la base de desarrollo.
- Todo bug corregido lleva primero una prueba que lo reproduce.
- El frontend usa `vitest` para la lógica, más una prueba de humo del flujo principal (consultar → tarjeta → vuelo → marcador).
- Las piezas copiadas del monitor se copian **con sus pruebas**, y esas pruebas tienen que seguir pasando.

### 7.1 Revisión de punta a punta (regla de Benji, 04/12/2026)

Todo cambio, por chico que sea, se revisa **en todas las capas** antes de decir que quedó:

1. **Frontend:** la validación, los textos y lo que se ve.
2. **Backend:** el dominio, los casos de uso, los esquemas de la API (pydantic) y sus mensajes.
3. **Base de datos:** restricciones (`CHECK`), tipos, índices y políticas. Si un límite cambia, se busca también en las migraciones y se agrega una migración nueva.
4. **Los demás módulos y pantallas que usan lo mismo:** reportes PDF y HTML, casos, historial, automáticas, avisos en vivo, el monitor si se tocó algo compartido.

Antes de avisar:
- Se busca el valor o la regla en **todo** el repositorio (`grep` en `frontend/`, `backend/app`, `backend/alembic` y `backend/tests`).
- Se corren las pruebas completas de backend (con integración) y de frontend.
- Se prueba **contra la API real de desarrollo** con un número simulado (crear, leer y borrar lo de prueba).

Origen: el mínimo de «Cada X minutos» se bajó en la pantalla y el servidor, pero la regla de la base seguía en 10 minutos y guardar falló frente a Benji.

---

## 8. Seguridad

- Secretos solo en `.env`, que está en `.gitignore`. Las credenciales del servicio interno **nunca** llegan al frontend.
- `.env.example` lista todas las variables, con un comentario de para qué sirve cada una y sin valores reales.
- Cada consulta queda en la bitácora de auditoría: usuario, fuente, identificador, fecha, resultado y si se entró por Oráculo.
- El identificador viaja en el **cuerpo** de la petición a nuestra API, no en la URL, para que no quede en los logs de nginx ni en el historial del navegador.
- El historial de consultas recientes del frontend vive **solo en memoria** de la pestaña: no se guarda en `localStorage` ni en cookies.
- Detrás del gateway, igual que el monitor: solo se confía en las IP de Oráculo, `GATEWAY_ONLY=si` en la VM, y `make up` se niega a arrancar en `AUTH_MODE=dev` fuera de la propia máquina.

---

## 9. Comandos del proyecto

Mantén esta sección actualizada conforme se creen los comandos.

Se ejecutan en Ubuntu (WSL). Desde PowerShell, en la carpeta del proyecto: `wsl make <comando>`.

```
make bootstrap       # programas en Ubuntu, base propia (5433) y dependencias; crea .env con secretos al azar
make up              # levanta PostgreSQL (5433), Redis (6380), API (8001) y nginx (http://localhost:8081), procesos propios
make down            # los detiene (no toca los del monitor)
make status          # qué corre y resultado de /health
make logs            # sigue los logs de la API, nginx, PostgreSQL y Redis
make test            # pruebas backend (con cobertura) + frontend
make lint            # ruff + mypy + eslint + prettier + tipos de TypeScript
make format          # aplica el formato de ruff y Prettier
make migrate         # aplica migraciones Alembic
make frontend-build  # compila el frontend que sirve nginx
make geo-copiar      # copia del monitor el mapa base, texturas y estrellas (solo lee del monitor)
make verificar-copia # compara las piezas copiadas contra el inventario (docs/piezas-del-monitor.md)
make db-shell        # consola SQL (psql) en la base de desarrollo
make db-dump         # respaldo de la base en backups/ (todas las filas: entra como dueño del PostgreSQL propio por su socket, se salta RLS; correr en la máquina de la base); falla si pg_dump falla
make demo-final      # crea o rehace la carpeta «Demo final» (3 números de prueba con 8 consultas cada uno, 01/12/2026) en la base de desarrollo; no consulta a nadie
make presentacion-final USUARIOS=benji,admin  # crea o rehace la carpeta «Presentación final» de esas personas (5550006666/7777/8888, 100 geos cada uno desde el 03/12/2026, corridas unos metros de su antena, coincidencias, automática y fichas); no consulta a nadie; solo en desarrollo, en la VM con CONFIRMO_PRODUCCION=si
```
