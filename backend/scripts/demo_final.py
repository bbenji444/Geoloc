"""La carpeta «Demo final» de la presentación, con sus 32 consultas (solo desarrollo).

Benji, 03/12/2026: «Genera un nuevo ejemplo con 3 números en una sola carpeta
de Casos que se llame Demo final, con 3 recorridos falsos de 8 puntos cada
uno»; el mismo día pidió cambiar «YO» por un cuarto número, de Altán
(5550009999). Este comando la arma en la base de **desarrollo** sin consultar a
nadie:

- **las 32 consultas** (8 por número) son lo que contesta la respuesta
  grabada de cada número (``FixtureLookupSource``, que recorre sus 8 puntos en
  orden; ``fuente_a.json`` para Telcel y ``fuente_b.json`` para Altán, en
  ``backend/tests/fixtures/sources``), normalizado por el
  dominio y guardado en la bitácora (``lookups``) como lo guarda una consulta
  de un número de prueba, pero con la hora de su parada (``DEMO_NUMBERS``) y a
  nombre de la persona del modo dev (``DEV_USER``);
- **la carpeta** se crea o se reemplaza con ``ManageCases`` (cada cambio con su
  auditoría): sus cuatro números con su etiqueta. Desde el 04/12/2026 la
  carpeta muestra sola todas las consultas de cada número que hizo su dueña
  (con el periodo de arriba del mapa): ya no se ligan a mano;
- **la ficha de cada equipo** (ADR-0004) se arma y se guarda en la caché con
  ``LookUpDevice``, como al tocar el IMEI en la app: el reporte de la carpeta
  solo usa fichas ya guardadas (nunca sale a internet), así que sin este
  paso un equipo que nadie ha abierto sale sin foto ni características.
  Solo sale a internet el **nombre del modelo** (a Wikimedia); si no
  responde, la carpeta queda igual y la ficha se arma la próxima vez.

Es idempotente: una consulta que ya existe (mismo número, compañía, hora y
resultado) se reusa, y si la persona ya tiene una carpeta «Demo final», se
le quitan **sus números de la demo** y se le vuelven a poner (mismo
id); los números que la persona agregó a mano a la carpeta se quedan. No
toca otras carpetas ni otras consultas.

**Equipos con ficha completa.** Cada IMEI usa un TAC real de la lista TAC
descargada cuyo modelo tiene artículo en Wikipedia con foto: Galaxy S23
(``35718943``), iPhone 15 (``35285287``) y Moto G54 5G (``35336126``). El
de Altán (Redmi Note 13) no trae IMEI, como las respuestas reales de Altán:
no tiene ficha. El
5550008888 era un Moto G84, pero el Moto G84 no tiene artículo en Wikipedia
ni elemento en Wikidata (03/12/2026): su ficha salía solo con el título.

**Por qué el martes 01/12/2026.** Las cuatro rutas son del mismo día, ya
pasado, para que la reproducción no tenga horas futuras. Como una carpeta
muestra todas las consultas de sus números (Benji, 04/12/2026), las 8 de
5550006666 también salen en «Demo presentación» y las de su búsqueda
automática en esta: para ver solo la demo, el periodo va del 01/12/2026 al
01/12/2026.

Uso (WSL, en la carpeta del proyecto): ``make demo-final``.

No hace: no llama a Telcel ni a Altán ni a la API; no corre fuera de
``APP_ENV=development`` ni con números que no sean de prueba
(``SOURCE_TEST_NUMBERS``); no toca la carpeta «Demo presentación» ni su
búsqueda automática.
"""

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable, Iterable, Sequence
from dataclasses import asdict, dataclass
from datetime import UTC, date, datetime, time
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx2
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.devices import build_device_lookup
from app.adapters.persistence.access_scope import as_user, create_api_engine
from app.adapters.persistence.automatic_lookups_repository import PostgresAutomaticLookups
from app.adapters.persistence.cases_repository import PostgresCases
from app.adapters.sources import parse_test_numbers
from app.adapters.sources.fixture_source import FixtureLookupSource
from app.api.auth import dev_user
from app.application.ports.lookup_source import LookupSourcePort
from app.application.use_cases.automatic_lookups import ManageAutomaticLookups
from app.application.use_cases.cases import CaseForm, ManageCases
from app.core.config import Settings, get_settings
from app.core.logging import configure_logging
from app.domain.access import AuthUser
from app.domain.cases import CaseStatus
from app.domain.devices import DeviceProfile
from app.domain.errors import ServiceUnavailableError
from app.domain.lookup import Location, LookupSource, normalize, status_of

logger = logging.getLogger(__name__)

DEMO_CASE_NAME = "Demo final"
DEMO_CASE_NOTES = (
    "Ejemplo para la presentación (Benji, 03/12/2026): cuatro teléfonos simulados "
    "(tres de Telcel y uno de Altán) con recorridos inventados del martes "
    "01/12/2026, de 09:00 a 13:50, por el "
    "Centro, la Doctores, Reforma, la Roma y la Del Valle. Ningún dato es real. Se rehace con "
    "«make demo-final»."
)
# El día de los cuatro recorridos (ver el docstring del módulo).
DEMO_DAY = date(2026, 12, 1)
# Las horas se escriben como se ven en pantalla (CLAUDE.md §6.3).
DEMO_TZ = ZoneInfo("America/Mexico_City")
_MS_PER_SECOND = 1000


class DemoRefusedError(RuntimeError):
    """El comando no corre aquí (otro entorno, números reales o datos grabados raros)."""


@dataclass(frozen=True, slots=True)
class DemoNumber:
    """Un número de la carpeta y a qué hora contestó cada una de sus consultas.

    Attributes:
        query: Sus 10 dígitos (un número de prueba).
        label: Su etiqueta en la carpeta.
        source: La compañía con la que está grabado (``fuente_a.json`` o
            ``fuente_b.json``).
        stops: La hora de cada consulta, en el orden de su recorrido grabado.
    """

    query: str
    label: str
    source: LookupSource
    stops: tuple[time, ...]

    def stop_times(self) -> tuple[datetime, ...]:
        """Las horas de sus consultas el día de la demo, con zona horaria."""
        return tuple(datetime.combine(DEMO_DAY, stop, DEMO_TZ) for stop in self.stops)


# En el orden en que se ven en la carpeta. Se agregan al revés, así que el
# color de fábrica (por orden de alta desde el 05/12/2026, ``laneColor`` de
# ``frontend/src/ui/trajectoryLanes.ts``; mate desde el 04/12/2026) va de
# abajo hacia arriba: 9999 azul acero, 8888 rosa vino, 7777 oliva y 6666
# lavanda.
# Inicios escalonados 20 minutos (09:00, 09:20, 09:40, 10:00) para que los recorridos se
# traslapen en la reproducción; paradas de 20 a 40 minutos y una larga por
# número (100, 80, 65 y 75 minutos). Cada parada es una geo en una antena
# distinta: con solo este día el mapa de calor (geos por lugar, 04/12/2026)
# sale parejo; se calienta donde el número se consultó más veces (por ejemplo,
# con la búsqueda automática de 5550006666). Dos coincidencias a propósito
# (menos de 500 m, el radio de fábrica, y de 30 minutos: ``COINCIDENCE_M`` y
# ``COINCIDENCE_MS`` de la pantalla), cerca pero nunca en
# el mismo punto: 6666 en La Ciudadela a las 10:00 con 7777 en Metro Balderas
# desde las 09:50 (unos 360 m), y 6666 en Plaza Río de Janeiro a las 12:05 con
# 8888 en Colima y Salamanca a las 12:20 (unos 350 m).
DEMO_NUMBERS = (
    DemoNumber(
        "5550006666",
        "Demo — Galaxy S23",
        LookupSource.A,
        # Garibaldi, Torre Latinoamericana, La Ciudadela, Monumento a la
        # Revolución (la larga), Plaza Río de Janeiro, Mercado Medellín,
        # Metro Chilpancingo y Metro Patriotismo.
        (
            time(9, 0),
            time(9, 30),
            time(10, 0),
            time(10, 25),
            time(12, 5),
            time(12, 40),
            time(13, 5),
            time(13, 35),
        ),
    ),
    DemoNumber(
        "5550007777",
        "Demo — iPhone 15",
        LookupSource.A,
        # Plaza Tlaxcoaque, Metro Balderas, Arena México, Centro Médico
        # Nacional Siglo XXI (la larga), Hospital General, Metro Obrera,
        # Metro San Antonio Abad y Metro Pino Suárez (cerca de donde empezó).
        (
            time(9, 20),
            time(9, 50),
            time(10, 20),
            time(10, 50),
            time(12, 10),
            time(12, 40),
            time(13, 10),
            time(13, 40),
        ),
    ),
    DemoNumber(
        "5550008888",
        "Demo — Moto G54 5G",
        LookupSource.A,
        # Metro San Cosme, Insurgentes y Sullivan, Ángel de la Independencia,
        # Torre Mayor (la larga), Metro Sevilla, Colima y Salamanca, Glorieta
        # de Insurgentes y Génova y Hamburgo.
        (
            time(9, 40),
            time(10, 5),
            time(10, 30),
            time(10, 55),
            time(12, 0),
            time(12, 20),
            time(12, 50),
            time(13, 20),
        ),
    ),
    DemoNumber(
        "5550009999",
        "Demo — Redmi Note 13",
        LookupSource.B,
        # Altán, en la Narvarte y la Del Valle (al sur de los otros tres):
        # Metro Etiopía, Metro Eugenia, Parque de los Venados, Metro Zapata,
        # Parque Hundido (la larga), WTC, Metro San Antonio y Metro San Pedro
        # de los Pinos.
        (
            time(10, 0),
            time(10, 25),
            time(10, 50),
            time(11, 15),
            time(11, 45),
            time(13, 0),
            time(13, 25),
            time(13, 50),
        ),
    ),
)

# La misma fila que escribe ``PostgresLookupLog`` (id de la secuencia, porque
# con la seguridad por filas ``RETURNING`` exige poder leerla), más la hora
# de la parada. Entra por Oráculo: no; IP: no se conoce.
_NEXT_ID = text("SELECT nextval(pg_get_serial_sequence('lookups', 'id'))")
_INSERT = text(
    """
    INSERT INTO lookups (id, user_id, source, query, status, result, duration_ms,
                         via_gateway, client_ip, automatic_lookup_id, created_at)
    VALUES (:id, app_user_id(), :source, :query, :status, CAST(:result AS jsonb),
            :duration_ms, false, NULL, NULL, :at)
    """
)
# Una consulta de la demo ya guardada: la de la misma persona, número,
# compañía y hora. Aunque haya cambiado la respuesta grabada no se guarda
# otra: un número no tiene dos geos al mismo segundo (el 05/12/2026 el 8888
# quedó con dos series, una por IMEI, y el calor contaba 2 geos en cada
# parada). La bitácora no se edita: si cambió la ruta, la fila vieja se
# quita a mano como administrador, con respaldo en backups/.
_FIND = text(
    """
    SELECT id FROM lookups
    WHERE user_id = app_user_id() AND query = :query AND source = :source
      AND created_at = :at
    ORDER BY id DESC
    LIMIT 1
    """
)


async def recorded_route(recorded: LookupSourcePort, number: DemoNumber) -> list[Location]:
    """Lo que contesta la respuesta grabada en cada parada del número, en orden.

    Args:
        recorded: Una fuente grabada recién creada (empieza en el primer punto).
        number: El número de la demo.

    Returns:
        Una ubicación con coordenadas por parada.

    Raises:
        DemoRefusedError: Si lo grabado no trae coordenadas o no tiene
            exactamente un punto por parada (la consulta siguiente debe volver
            al primero).
    """
    route: list[Location] = []
    for _ in range(len(number.stops) + 1):
        record = await recorded.fetch(number.source, number.query)
        location = normalize(number.query, number.source, record) if record else None
        if location is None or not location.has_coordinates:
            msg = f"La respuesta grabada de {number.label} no trae coordenadas."
            raise DemoRefusedError(msg)
        route.append(location)
    # Un punto por parada: las 8 distintas y la novena de vuelta en la primera.
    first, again = route[0], route.pop()
    distinct = {(location.lat, location.lng) for location in route}
    if len(distinct) != len(number.stops) or (again.lat, again.lng) != (first.lat, first.lng):
        msg = f"La respuesta grabada de {number.label} no tiene {len(number.stops)} puntos."
        raise DemoRefusedError(msg)
    return route


async def _save_lookups(
    engine: AsyncEngine, number: DemoNumber, route: Sequence[Location], duration_ms: int
) -> None:
    async with engine.begin() as conn:
        for at, location in zip(number.stop_times(), route, strict=True):
            values = {
                "query": number.query,
                "source": number.source.value,
                "at": at,
                "result": json.dumps(asdict(location), ensure_ascii=False),
            }
            found = (await conn.execute(_FIND, values)).scalar_one_or_none()
            if found is None:
                found = int((await conn.execute(_NEXT_ID)).scalar_one())
                await conn.execute(
                    _INSERT,
                    {
                        **values,
                        "id": found,
                        "status": status_of(location).value,
                        "duration_ms": duration_ms,
                    },
                )


async def _empty_case(cases: ManageCases, user: AuthUser) -> int:
    # La más reciente de la persona con ese nombre se reusa; si por error hay
    # otras «Demo final» suyas, se borran (``deleted_at``) para no confundir.
    own = [case for case in await cases.visible() if case.own and case.draft.name == DEMO_CASE_NAME]
    if not own:
        created = await cases.create(user, None, CaseForm(DEMO_CASE_NAME, DEMO_CASE_NOTES))
        return created.summary.case_id
    keep, *repeated = own
    for case in repeated:
        await cases.delete(user, None, case.case_id)
    # Abierta antes de quitarle números: una cerrada no deja cambiarlos.
    await cases.update(
        user, None, keep.case_id, CaseForm(DEMO_CASE_NAME, DEMO_CASE_NOTES, CaseStatus.OPEN)
    )
    # Solo los de la demo: un número que la persona agregó a mano se queda.
    demo = {number.query for number in DEMO_NUMBERS}
    for query in keep.numbers:
        if query in demo:
            await cases.remove_number(user, None, keep.case_id, query)
    return keep.case_id


async def build_demo_case(
    engine: AsyncEngine, user: AuthUser, fixture_dir: Path, *, duration_ms: int
) -> int:
    """Guarda las 32 consultas y deja la carpeta «Demo final» con sus 4 números.

    Args:
        engine: Engine con el contexto de la petición (``create_api_engine``).
        user: A nombre de quién (la persona del modo dev).
        fixture_dir: La carpeta de las respuestas grabadas
            (``SOURCE_FIXTURE_DIR``).
        duration_ms: Cuánto tardó cada consulta (la espera de un número de
            prueba, ``SOURCE_TEST_DELAY_SECONDS``).

    Returns:
        El id de la carpeta.

    Raises:
        DemoRefusedError: Si lo grabado no es un recorrido de un punto por
            parada con coordenadas.
    """
    cases = ManageCases(
        PostgresCases(engine),
        ManageAutomaticLookups(PostgresAutomaticLookups(engine), lambda: datetime.now(DEMO_TZ)),
    )
    with as_user(user):
        for number in DEMO_NUMBERS:
            # Una fuente nueva por número: empieza en su primer punto.
            route = await recorded_route(FixtureLookupSource(fixture_dir), number)
            await _save_lookups(engine, number, route, duration_ms)
        case_id = await _empty_case(cases, user)
        # El último que entra sale primero en la carpeta (``added_at`` más
        # reciente): se agregan al revés para que queden en el orden de
        # ``DEMO_NUMBERS``. Sus consultas salen solas en la carpeta (son de
        # la misma persona): no se ligan.
        for number in reversed(DEMO_NUMBERS):
            await cases.add_number(user, None, case_id, number.query, label=number.label)
    return case_id


async def demo_imeis(fixture_dir: Path) -> list[str]:
    """Los IMEI distintos que traen las respuestas grabadas de la demo, en orden.

    Args:
        fixture_dir: La carpeta de las respuestas grabadas.

    Returns:
        Un IMEI por equipo (sin repetir).
    """
    found: list[str] = []
    for number in DEMO_NUMBERS:
        for location in await recorded_route(FixtureLookupSource(fixture_dir), number):
            if location.imei and location.imei not in found:
                found.append(location.imei)
    return found


async def arm_device_profiles(
    look_up: Callable[[str], Awaitable[DeviceProfile]], imeis: Iterable[str]
) -> int:
    """Arma y guarda la ficha de cada equipo, como al tocar su IMEI en la app.

    Si el catálogo de internet no contesta, se avisa y se sigue: la carpeta
    ya quedó y la ficha se arma la próxima vez que se abra.

    Args:
        look_up: ``LookUpDevice.run`` (guarda la ficha en la caché).
        imeis: Los IMEI de la demo.

    Returns:
        Cuántas fichas quedaron completas (con características).
    """
    complete = 0
    for imei in imeis:
        try:
            profile = await look_up(imei)
        except ServiceUnavailableError:
            logger.warning("No se pudo armar la ficha de un equipo de la demo")
            continue
        if profile.complete and profile.sections:
            complete += 1
        else:
            logger.warning("Ficha de un equipo de la demo sin características")
    return complete


def _check_settings(settings: Settings) -> None:
    if settings.app_env != "development":
        msg = "La «Demo final» solo se arma en la base de desarrollo (APP_ENV=development)."
        raise DemoRefusedError(msg)
    simulated = parse_test_numbers(settings.source_test_numbers)
    real = [number.label for number in DEMO_NUMBERS if number.query not in simulated]
    if real:
        # Con SOURCE_MODE=http, consultarlos desde la carpeta costaría.
        msg = f"No son números de prueba en SOURCE_TEST_NUMBERS: {', '.join(real)}."
        raise DemoRefusedError(msg)


async def run(settings: Settings) -> int:
    """Arma la carpeta en la base de desarrollo de ``settings``.

    Args:
        settings: La configuración del ``.env``.

    Returns:
        El id de la carpeta.

    Raises:
        DemoRefusedError: Fuera de desarrollo, con números que no son de
            prueba o con datos grabados que no sirven.
    """
    _check_settings(settings)
    engine = create_api_engine(settings.database_url())
    try:
        case_id = await build_demo_case(
            engine,
            dev_user(settings.dev_user),
            settings.source_fixture_dir,
            duration_ms=round(settings.source_test_delay_seconds * _MS_PER_SECOND),
        )
        async with httpx2.AsyncClient(follow_redirects=False) as client:
            devices = build_device_lookup(settings, engine, client, lambda: datetime.now(UTC))
            imeis = await demo_imeis(settings.source_fixture_dir)
            complete = await arm_device_profiles(devices.run, imeis)
            await devices.shutdown()
        logger.info(
            "Fichas de los equipos de la demo",
            extra={"devices": len(imeis), "device_complete": complete},
        )
        return case_id
    finally:
        await engine.dispose()


def main() -> None:
    """Punto de entrada de ``python -m scripts.demo_final``."""
    settings = get_settings()
    configure_logging(settings.log_level)
    case_id = asyncio.run(run(settings))
    logger.info("Carpeta «Demo final» lista", extra={"case_id": case_id})


if __name__ == "__main__":
    main()
