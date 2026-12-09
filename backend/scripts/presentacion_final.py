"""La carpeta «Presentación final»: 100 geolocalizaciones realistas por número.

Benji, 07/12/2026, para su presentación de diciembre: una carpeta de «Casos»
llamada «Presentación final» con los tres números simulados de Telcel
(5550006666, 5550007777 y 5550008888; los tres están en ``fuente_a.json``,
ninguno en ``fuente_b.json``), cada uno con **100 geolocalizaciones** del
jueves 03/12/2026 a este momento (la presentación es el miércoles 09/12: con
«7 días» se ven las 100; Benji, 08/12/2026), con un patrón humano que se luzca en
el mapa de calor, las coincidencias, los filtros de fecha y la reproducción.
Este comando la arma **sin consultar a nadie** (ni a Telcel, ni a Altán, ni a
la API), para cada persona que se le pase (``--usuarios benji,admin``):

- **las 300 consultas** (``lookups``, estado ``found``, a nombre de la
  persona), con la hora de cada geo guardada en UTC y nunca después de este
  momento. El equipo (IMEI, modelo, MCC y MNC) sale de la respuesta grabada de
  cada número (``FixtureLookupSource``), igual que en ``demo_final.py``; el
  resto (antena, LAC, coordenadas y radio) lo inventa ``generate_geos``;
- **la carpeta** se crea o se reusa con ``ManageCases`` (cada cambio con su
  auditoría), con sus tres números y su etiqueta, abierta y con los tres
  prendidos en el mapa (``save_view``, el principal es 6666);
- **la búsqueda automática** de 5550007777 (Telcel, nunca las dos
  compañías) se crea como «Seguir» desde la carpeta (``ManageCases.follow``):
  «desde el 03/12/2026 09:00, hasta el 31/12/2026 21:00, cada 6 horas», sin
  correo. Sus corridas ya pasadas (``automatic_lookup_runs``, una por hora
  programada hasta este momento) quedan ligadas a la consulta que «hizo»
  cada una: 21 de las 100 de ese número, si se corre el 08/12 a mediodía.
  Las corridas que vengan las hace el reloj de la API (si está prendido)
  con la respuesta grabada: un número simulado nunca va a la compañía;
- **la ficha de cada equipo** se arma y se guarda como en ``demo_final.py``
  (``arm_device_profiles``; solo sale a internet el nombre del modelo, y solo
  si la ficha no está ya en la caché).

**El patrón** (``generate_geos``, función pura con semilla fija ``SEED``):
cada número tiene casa (noches, madrugadas y fines de semana), trabajo (días
hábiles, de oficina, con su comida cerca), trayectos de ida y vuelta en horas
pico y salidas (``EVENTS``). La posición del teléfono es normal (gaussiana)
alrededor de cada lugar: de 120 a 150 m en casa y trabajo, 30 m en un bar o
restaurante, 250 m en un parque y 350 m en el camino. Como las respuestas
reales traen las coordenadas **de la antena**, no las del teléfono, cada
posición se cambia por la antena más cercana de una red inventada (un sitio
cada ~420 m, corrido hasta 70 m para que no se vea en cuadrícula, tres
sectores con su CELLID, un LAC por zona y radio de 450 a 900 m). Así el mapa
de calor (geos por sitio, 4 decimales) junta las de casa y las de trabajo en
pocos sitios: son los lugares más calientes. Las horas son al azar (más de
día que de noche, al menos 10 min entre dos del mismo número), más las de
las coincidencias y las de la automática.

Anclas (todas en lugares públicos, para que nada apunte a una casa real):

======  ==========================  ===========================  ===================
Número  Casa                        Trabajo                      Comida
======  ==========================  ===========================  ===================
6666    Narvarte (Pestalozzi/Xola)  Polanco (Masaryk)            Parque Lincoln
7777    Iztapalapa (Jardín          Centro Histórico (Madero y   Alameda Central
        Cuitláhuac)                 Bolívar)
8888    Azcapotzalco (Jardín        Santa Fe (Javier Barros      Centro Santa Fe
        Hidalgo)                    Sierra)
======  ==========================  ===========================  ===================

**Coincidencias** (las reglas reales: menos de 500 m y menos de 30 min contra
la última geo del otro, ``app.domain.coincidences``): 6666 y 7777 en un bar de
la Roma Norte (Álvaro Obregón y Córdoba) el jueves 03/12 de 20:30 a 00:30 y
el sábado 05/12 de 21:00 a 01:30; los tres en una cena en la Condesa
(Michoacán y Ámsterdam) el viernes 04/12 de 21:00 a 23:30; y 7777 en la casa
de 8888 el domingo 06/12 de 14:00 a 18:30. En cada una se ven por turnos (uno
y a los 10 min el otro), así que salen varias veces cada una.

**Cada geo reporta su antena unos metros corrida** (``reported_position``,
Benji, 08/12/2026: «en la vida real no siempre te arroja en el mismo lugar
exacto»): σ de 25 m y nunca más de 60 m. La celda, el LAC y el radio son los
de la antena.

**Idempotente.** Al volver a correrlo, para cada persona: la carpeta
«Presentación final» se reusa (mismo id; si hubiera repetidas, se borran) y
se le quitan y vuelven a poner **sus tres números**, con la etiqueta que la
persona les haya puesto (uno agregado a mano se queda); sus automáticas de
la demo (nota «Caso: Presentación final» sobre estos números) se borran como
en la app y se crea otra; y **sus consultas de estos tres números** se
rehacen: se borran y se vuelven a escribir. La
bitácora no tiene política de DELETE (con ``FORCE ROW LEVEL SECURITY`` nadie
puede borrar una consulta), así que, como las pruebas de ``demo_final``, se
quita el ``FORCE`` **dentro de una sola transacción** y se vuelve a poner
antes de confirmarla: el cambio de esquema es transaccional, ninguna otra
conexión lo ve, y si algo falla todo se deshace. El borrado se limita a esa
persona y a esos tres números; no toca a otras personas, otros números ni
otras carpetas. Se conservan (y se avisa cuántas) las consultas que una
corrida de **otra** búsqueda automática o una liga vieja de ``case_lookups``
todavía señalan: quitarlas rompería esas filas.

**Solo en desarrollo** (``APP_ENV=development``). Para correrlo en la VM
(``APP_ENV=production``) hay que pasar ``--confirmo-produccion``: borra y
reescribe las consultas de esos números de esas personas, y cualquier carpeta
suya con esos números las mostrará. En los dos casos los tres números tienen
que estar en ``SOURCE_TEST_NUMBERS``: si no, la automática los consultaría de
verdad (y costaría).

Uso (WSL, en la carpeta del proyecto)::

    make presentacion-final USUARIOS=benji,admin
    make presentacion-final USUARIOS=benji CONFIRMO_PRODUCCION=si   # en la VM

o, desde ``backend/``::

    uv run python -m scripts.presentacion_final --usuarios benji,admin [--confirmo-produccion]

Al terminar escribe un resumen corto: por persona, su carpeta, su automática
y cuántas geos tiene cada número (los números van tapados, «55 •••• 6666»).

No hace: no llama a Telcel, a Altán ni a la API; no toca la «Demo final», la
«Demo presentación» ni sus automáticas; no manda correos ni avisos en vivo
(las pestañas abiertas se ven al día al recargar).
"""

import argparse
import asyncio
import json
import logging
import math
import random
import sys
from bisect import bisect_right
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import asdict, dataclass
from datetime import UTC, date, datetime, time, timedelta
from enum import StrEnum
from functools import cache
from pathlib import Path

import httpx2
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.adapters.devices import build_device_lookup
from app.adapters.persistence.access_scope import as_system, as_user, create_api_engine
from app.adapters.persistence.automatic_lookups_repository import PostgresAutomaticLookups
from app.adapters.persistence.cases_repository import PostgresCases
from app.adapters.sources import parse_test_numbers
from app.adapters.sources.fixture_source import FixtureLookupSource
from app.application.clock import MEXICO_CITY
from app.application.use_cases.automatic_lookups import (
    AutomaticLookupForm,
    ManageAutomaticLookups,
)
from app.application.use_cases.cases import CaseForm, ManageCases, follow_note
from app.core.config import Settings, get_settings
from app.core.logging import configure_logging
from app.domain.access import AuthUser, Role
from app.domain.automatic_lookups import EveryRequest, RunStatus, masked_phone, run_key
from app.domain.automatic_plan import EveryRule, ScheduleMode
from app.domain.cases import CaseStatus, distance_m
from app.domain.lookup import Location, LookupSource, LookupStatus, SourceRecord, normalize
from scripts.demo_final import arm_device_profiles

logger = logging.getLogger(__name__)

CASE_NAME = "Presentación final"
CASE_NOTES = (
    "Ejemplo para la presentación (Benji, 07/12/2026): tres teléfonos simulados de "
    "Telcel con 100 geolocalizaciones cada uno, de la semana del jueves 03/12 al "
    "miércoles 09/12/2026: "
    "casa, trabajo, trayectos y salidas de fin de semana. Coinciden en un bar de la "
    "Roma Norte (jueves y sábado), en una cena en la Condesa (viernes, los tres) y "
    "en una casa de Azcapotzalco (domingo). 5550007777 tiene su búsqueda automática "
    "cada 6 horas. Ningún dato es real. Se rehace con «make presentacion-final»."
)
# Del jueves 03/12/2026 a las 00:00 hasta el final del miércoles 09/12/2026,
# en la hora de la Ciudad de México. Benji, 08/12/2026: la presentación es el
# 09/12 y con «7 días» (ese día y los seis anteriores) se tienen que ver las
# 100. Antes era del 30/11 al 07/12. El fin no se incluye; nunca se siembra
# después de este momento.
PERIOD_START = datetime(2026, 12, 3, tzinfo=MEXICO_CITY)
PERIOD_END = datetime(2026, 12, 10, tzinfo=MEXICO_CITY)
GEOS_PER_NUMBER = 100
# Semilla fija: con el mismo «hasta» salen exactamente los mismos puntos.
SEED = 20261207

# ---------------------------------------------------------------- La red de antenas
#
# Centro de la proyección local (el Zócalo): en los ~25 km de la ciudad la
# Tierra se trata como plana sin que se note en el mapa.
_ORIGIN_LAT, _ORIGIN_LNG = 19.4326, -99.1332
# Metros por grado a la latitud de la Ciudad de México (WGS84, ~19.4° N).
_M_PER_DEG_LAT = 110_697.0
_M_PER_DEG_LNG = 105_014.0
# En la zona urbana de la CDMX los sitios de una compañía quedan a unos
# 300-700 m: uno cada 420 m, corrido hasta 70 m para que no se vean en fila.
ANTENNA_SPACING_M = 420.0
_ANTENNA_JITTER_M = 70.0
# Radio de cobertura de una celda urbana (las grabadas usan 850 m).
RADIUS_MIN_M, RADIUS_MAX_M = 450.0, 900.0
_RADIUS_STEP_M = 10
# Cada sitio tiene tres sectores de 120° (lo típico); cada uno con su CELLID y
# las mismas coordenadas, como «los sectores de una misma torre» del calor.
_SECTORS = 3
_FULL_TURN_DEG = 360.0
# El código de sitio: 7 dígitos (con el sector, un CELLID de 8 como los grabados).
_SITE_BASE = 3_000_000
_SITE_ROW = 1000
_SITE_OFFSET = 500
# Un LAC junta unos 8 × 8 sitios (~3.4 km de lado); cabe en 16 bits.
_LAC_BLOCK = 8
_LAC_BASE = 20_000
_LAC_ROW = 100
_LAC_OFFSET = 50
_COORD_DECIMALS = 6
# Benji, 08/12/2026: «hay puntos que son exactamente en el mismo lugar… en la
# vida real no siempre te arroja en el mismo lugar exacto; a lo mejor te
# agrega un par de metros». Cada geo reporta su antena corrida al azar
# (normal, σ de 25 m y nunca más de 60 m): al acercarse en el mapa se ven
# geos cercanas pero distintas. La celda, el LAC y el radio son los de la
# antena.
_FIX_SPREAD_M = 25.0
_FIX_MAX_M = 60.0

# ---------------------------------------------------------------- El día de cada número
#
# Dispersión (σ) del teléfono alrededor de cada lugar, en metros.
_HOME_SPREAD_M = 120.0
_WORK_SPREAD_M = 150.0
_LUNCH_SPREAD_M = 80.0
_PARK_SPREAD_M = 250.0
_VENUE_SPREAD_M = 30.0
# En el camino, alrededor de la línea recta entre los dos lugares.
_MOVE_SPREAD_M = 350.0
# Dos lugares a menos de esto son el mismo (ir de casa a casa no es trayecto).
_SAME_PLACE_M = 100.0
# Velocidad media en el tráfico de la ciudad, y el tiempo mínimo y máximo de
# un traslado a una salida.
_TRAVEL_KMH = 15.0
_MIN_TRAVEL = timedelta(minutes=15)
_MAX_TRAVEL = timedelta(minutes=90)
_M_PER_KM = 1000.0
_MINUTES_PER_HOUR = 60
# Cuánto se mueve cada día la salida de casa y la del trabajo (± minutos).
_ROUTINE_JITTER_MIN = 15
# De la oficina a la comida, caminando.
_WALK = timedelta(minutes=10)
_DAY = timedelta(days=1)
# date.weekday(): sábado y domingo.
_SATURDAY = 5

# ---------------------------------------------------------------- Las horas de las geos
#
# Al menos 10 min entre dos geos del mismo número (dos consultas seguidas no
# dicen nada nuevo).
MIN_GAP = timedelta(minutes=10)
# Las consultas se hacen sobre todo de 07:00 a 23:00; de noche, una de cada tres.
_DAY_FROM_HOUR, _DAY_TO_HOUR = 7, 23
_NIGHT_WEIGHT = 0.35
# Tope de intentos al repartir las horas (con 100 geos sobra muchísimo).
_MAX_TRIES = 200_000
# En una coincidencia se ven por turnos: el primero a los 20 min de llegar,
# el siguiente 10 min después y otra ronda cada 75 min (con 3 personas, la
# primera y la última quedan a 20 min: menos de los 30 de la regla).
_ROUND_FIRST = timedelta(minutes=20)
_ROUND_EVERY = timedelta(minutes=75)
_TURN = timedelta(minutes=10)
_ROUND_MARGIN = timedelta(minutes=10)
_TURN_JITTER_S = 120


class PresentationRefusedError(RuntimeError):
    """El comando no corre aquí (entorno, números, personas o datos grabados)."""


class PlaceKind(StrEnum):
    """Qué es un lugar para el número (lo usan las pruebas y el resumen)."""

    HOME = "casa"
    WORK = "trabajo"
    LUNCH = "comida"
    OUTING = "salida"


@dataclass(frozen=True, slots=True)
class Place:
    """Un lugar donde pasa el tiempo un número.

    Attributes:
        name: Cómo se llama (para leer el código y las pruebas).
        lat: Latitud del lugar.
        lng: Longitud del lugar.
        spread_m: Dispersión (σ) del teléfono alrededor del lugar, en metros.
        kind: Casa, trabajo, comida o salida.
    """

    name: str
    lat: float
    lng: float
    spread_m: float
    kind: PlaceKind


@dataclass(frozen=True, slots=True)
class Routine:
    """Un día hábil: a qué hora sale, llega, come y regresa (hora de la CDMX)."""

    leave_home: time
    arrive_work: time
    lunch_start: time
    lunch_end: time
    leave_work: time
    arrive_home: time


@dataclass(frozen=True, slots=True)
class Target:
    """Un número de la carpeta, con sus lugares de siempre.

    Attributes:
        query: Sus 10 dígitos (un número simulado).
        label: Su etiqueta en la carpeta.
        home: Su casa.
        work: Su trabajo.
        lunch: Donde come los días hábiles.
        routine: Su horario de un día hábil.
    """

    query: str
    label: str
    home: Place
    work: Place
    lunch: Place
    routine: Routine


@dataclass(frozen=True, slots=True)
class Event:
    """Una salida: un lugar, de qué hora a qué hora y quién va.

    Con dos o más números es una coincidencia planeada.

    Attributes:
        place: Dónde.
        start: Desde cuándo (hora de la CDMX).
        end: Hasta cuándo.
        queries: Los números que van, en el orden de sus turnos.
    """

    place: Place
    start: datetime
    end: datetime
    queries: tuple[str, ...]

    @property
    def shared(self) -> bool:
        """Si van dos o más números (una coincidencia)."""
        return len(self.queries) > 1


@dataclass(frozen=True, slots=True)
class Stay:
    """Un rato en un lugar; entre dos ``Stay`` seguidos, el número va en camino."""

    start: datetime
    end: datetime
    place: Place


@dataclass(frozen=True, slots=True)
class Antenna:
    """Un sitio de la red inventada.

    Attributes:
        site: Su código (7 dígitos); el CELLID le agrega el sector.
        x: Metros al este del Zócalo.
        y: Metros al norte del Zócalo.
        lat: Latitud (6 decimales, como las respuestas).
        lng: Longitud.
        lac: Su código de área.
        radius_m: Su radio de cobertura.
    """

    site: int
    x: float
    y: float
    lat: float
    lng: float
    lac: str
    radius_m: float


@dataclass(frozen=True, slots=True)
class Geo:
    """Una geolocalización generada: la antena que atendió al teléfono y cuándo.

    Attributes:
        query: El número.
        at: Cuándo terminó la consulta (UTC).
        lat: Latitud que reportó la compañía (la antena, corrida unos metros:
            ``reported_position``).
        lng: Longitud que reportó la compañía.
        cell_id: La celda (sitio y sector).
        lac: El código de área.
        radius_m: El radio de cobertura de la antena.
        doing: Qué hacía: ``casa``, ``trabajo``, ``comida``, ``salida`` o
            ``trayecto``.
        place: El lugar donde estaba (``None`` en un trayecto).
        slot: La hora programada (CDMX) si la hizo la búsqueda automática.
    """

    query: str
    at: datetime
    lat: float
    lng: float
    cell_id: str
    lac: str
    radius_m: float
    doing: str
    place: str | None
    slot: datetime | None


def _place(name: str, lat: float, lng: float, spread_m: float, kind: PlaceKind) -> Place:
    return Place(name, lat, lng, spread_m, kind)


def _home(name: str, lat: float, lng: float) -> Place:
    return _place(name, lat, lng, _HOME_SPREAD_M, PlaceKind.HOME)


def _work(name: str, lat: float, lng: float) -> Place:
    return _place(name, lat, lng, _WORK_SPREAD_M, PlaceKind.WORK)


def _lunch(name: str, lat: float, lng: float) -> Place:
    return _place(name, lat, lng, _LUNCH_SPREAD_M, PlaceKind.LUNCH)


def _park(name: str, lat: float, lng: float) -> Place:
    return _place(name, lat, lng, _PARK_SPREAD_M, PlaceKind.OUTING)


def _venue(name: str, lat: float, lng: float) -> Place:
    return _place(name, lat, lng, _VENUE_SPREAD_M, PlaceKind.OUTING)


def _local(day: date, hour: int, minute: int = 0) -> datetime:
    return datetime.combine(day, time(hour, minute), MEXICO_CITY)


# En el orden en que se ven en la carpeta (6666 arriba, el principal).
TARGETS = (
    Target(
        "5550006666",
        "Objetivo 1 — Galaxy S23",
        home=_home("Narvarte (Pestalozzi y Xola)", 19.3958, -99.1535),
        work=_work("Polanco (Presidente Masaryk)", 19.4330, -99.1960),
        lunch=_lunch("Parque Lincoln", 19.4296, -99.1978),
        routine=Routine(time(7, 40), time(8, 25), time(14), time(15), time(18, 30), time(19, 20)),
    ),
    Target(
        "5550007777",
        "Objetivo 2 — iPhone 15",
        home=_home("Iztapalapa (Jardín Cuitláhuac)", 19.3575, -99.0920),
        work=_work("Centro Histórico (Madero y Bolívar)", 19.4334, -99.1386),
        lunch=_lunch("Alameda Central", 19.4357, -99.1446),
        routine=Routine(time(6, 40), time(7, 55), time(14), time(14, 50), time(17), time(18, 20)),
    ),
    Target(
        "5550008888",
        "Objetivo 3 — Moto G54 5G",
        home=_home("Azcapotzalco (Jardín Hidalgo)", 19.4846, -99.1858),
        work=_work("Santa Fe (Javier Barros Sierra)", 19.3655, -99.2605),
        lunch=_lunch("Centro Santa Fe", 19.3615, -99.2738),
        routine=Routine(time(6, 50), time(8, 20), time(14), time(15), time(18, 15), time(19, 45)),
    ),
)
NUMBERS = tuple(target.query for target in TARGETS)
_Q6, _Q7, _Q8 = NUMBERS

BAR_ROMA = _venue("Bar en la Roma Norte (Álvaro Obregón y Córdoba)", 19.4172, -99.1588)
DINNER_CONDESA = _venue("Cena en la Condesa (Michoacán y Ámsterdam)", 19.4113, -99.1696)
# La visita del domingo: en la casa de 8888, los dos en la misma sala.
HOUSE_8888 = _venue("Casa de 5550008888 (Azcapotzalco)", 19.4846, -99.1858)

_THU, _FRI, _SAT = date(2026, 12, 3), date(2026, 12, 4), date(2026, 12, 5)
_SUN, _MON = date(2026, 12, 6), date(2026, 12, 7)
EVENTS = (
    Event(
        _venue("Cineteca Nacional", 19.3600, -99.1644),
        _local(_MON, 20),
        _local(_MON, 22, 30),
        (_Q6,),
    ),
    Event(
        _venue("Arena Ciudad de México", 19.4933, -99.1740),
        _local(_MON, 19, 30),
        _local(_MON, 23),
        (_Q8,),
    ),
    Event(BAR_ROMA, _local(_THU, 20, 30), _local(_FRI, 0, 30), (_Q6, _Q7)),
    Event(DINNER_CONDESA, _local(_FRI, 21), _local(_FRI, 23, 30), (_Q6, _Q7, _Q8)),
    Event(
        _park("Parque Tezozómoc", 19.4843, -99.2093),
        _local(_SAT, 8),
        _local(_SAT, 10, 30),
        (_Q8,),
    ),
    Event(
        _park("Bosque de Chapultepec (Museo de Antropología)", 19.4260, -99.1863),
        _local(_SAT, 11, 30),
        _local(_SAT, 15),
        (_Q6,),
    ),
    Event(
        _venue("Mercado de Jamaica", 19.4096, -99.1218),
        _local(_SAT, 11, 30),
        _local(_SAT, 14),
        (_Q7,),
    ),
    Event(BAR_ROMA, _local(_SAT, 21), _local(_SUN, 1, 30), (_Q6, _Q7)),
    Event(
        _park("Coyoacán (Jardín Centenario)", 19.3497, -99.1624),
        _local(_SUN, 12, 30),
        _local(_SUN, 17),
        (_Q6,),
    ),
    Event(HOUSE_8888, _local(_SUN, 14), _local(_SUN, 18, 30), (_Q7, _Q8)),
)

# La búsqueda automática de la demo: 5550007777, cada 6 horas (09:00, 15:00,
# 21:00 y 03:00) desde el primer día y hasta fin de mes. Su fuente grabada
# recorre el Centro sur, cerca de su trabajo: lo que traigan las corridas
# que vengan no desentona.
AUTOMATIC_QUERY = _Q7
AUTOMATIC_START = _local(PERIOD_START.date(), 9)
AUTOMATIC_END = _local(date(2026, 12, 31), 21)
AUTOMATIC_EVERY_MINUTES = 360
AUTOMATIC_NOTE = follow_note(CASE_NAME)


# ---------------------------------------------------------------- Generación (pura)


def _to_xy(lat: float, lng: float) -> tuple[float, float]:
    return (lng - _ORIGIN_LNG) * _M_PER_DEG_LNG, (lat - _ORIGIN_LAT) * _M_PER_DEG_LAT


def _to_latlng(x: float, y: float) -> tuple[float, float]:
    return _ORIGIN_LAT + y / _M_PER_DEG_LAT, _ORIGIN_LNG + x / _M_PER_DEG_LNG


@cache
def _antenna(column: int, row: int) -> Antenna:
    # Cada sitio sale siempre igual (su propia semilla): la misma antena tiene
    # las mismas coordenadas, LAC y radio en todas las geos y corridas.
    rng = random.Random(f"antena:{column}:{row}")  # noqa: S311 — demo, no cripto
    x = column * ANTENNA_SPACING_M + rng.uniform(-_ANTENNA_JITTER_M, _ANTENNA_JITTER_M)
    y = row * ANTENNA_SPACING_M + rng.uniform(-_ANTENNA_JITTER_M, _ANTENNA_JITTER_M)
    lat, lng = _to_latlng(x, y)
    radius = round(rng.uniform(RADIUS_MIN_M, RADIUS_MAX_M) / _RADIUS_STEP_M) * _RADIUS_STEP_M
    lac = (
        _LAC_BASE
        + (column // _LAC_BLOCK + _LAC_OFFSET) * _LAC_ROW
        + (row // _LAC_BLOCK + _LAC_OFFSET)
    )
    return Antenna(
        site=_SITE_BASE + (column + _SITE_OFFSET) * _SITE_ROW + (row + _SITE_OFFSET),
        x=x,
        y=y,
        lat=round(lat, _COORD_DECIMALS),
        lng=round(lng, _COORD_DECIMALS),
        lac=str(lac),
        radius_m=float(radius),
    )


def reported_position(antenna: Antenna, rng: random.Random) -> tuple[float, float]:
    """Dónde reporta la compañía a la antena en una consulta: unos metros corrida.

    Args:
        antenna: La antena que atendió.
        rng: El azar de ese número.

    Returns:
        Latitud y longitud, a menos de ``_FIX_MAX_M`` de la antena.
    """
    dx, dy = rng.gauss(0, _FIX_SPREAD_M), rng.gauss(0, _FIX_SPREAD_M)
    far = math.hypot(dx, dy)
    if far > _FIX_MAX_M:
        dx, dy = dx * _FIX_MAX_M / far, dy * _FIX_MAX_M / far
    lat, lng = _to_latlng(antenna.x + dx, antenna.y + dy)
    return round(lat, _COORD_DECIMALS), round(lng, _COORD_DECIMALS)


def serving_antenna(lat: float, lng: float) -> tuple[Antenna, str]:
    """La antena que atiende a un teléfono en ese punto y la celda (sector).

    Es la más cercana de la red inventada; el sector sale del rumbo de la
    antena al teléfono (tres de 120°).

    Args:
        lat: Latitud del teléfono.
        lng: Longitud del teléfono.

    Returns:
        La antena y su CELLID (código del sitio y el sector, 8 dígitos).

    Example:
        >>> antenna, cell = serving_antenna(19.4326, -99.1332)
        >>> cell.startswith(str(antenna.site))
        True
    """
    x, y = _to_xy(lat, lng)
    column, row = round(x / ANTENNA_SPACING_M), round(y / ANTENNA_SPACING_M)
    best = min(
        (_antenna(i, j) for i in range(column - 1, column + 2) for j in range(row - 1, row + 2)),
        key=lambda antenna: (antenna.x - x) ** 2 + (antenna.y - y) ** 2,
    )
    bearing = math.degrees(math.atan2(x - best.x, y - best.y)) % _FULL_TURN_DEG
    sector = int(bearing // (_FULL_TURN_DEG / _SECTORS)) + 1
    return best, f"{best.site}{sector}"


def _workday(target: Target, day: date, rng: random.Random) -> list[Stay]:
    routine = target.routine
    morning = timedelta(minutes=rng.randint(-_ROUTINE_JITTER_MIN, _ROUTINE_JITTER_MIN))
    evening = timedelta(minutes=rng.randint(-_ROUTINE_JITTER_MIN, _ROUTINE_JITTER_MIN))
    midnight = datetime.combine(day, time(), MEXICO_CITY)

    def at(moment: time) -> datetime:
        return datetime.combine(day, moment, MEXICO_CITY)

    return [
        Stay(midnight, at(routine.leave_home) + morning, target.home),
        Stay(at(routine.arrive_work) + morning, at(routine.lunch_start), target.work),
        Stay(at(routine.lunch_start) + _WALK, at(routine.lunch_end), target.lunch),
        Stay(at(routine.lunch_end) + _WALK, at(routine.leave_work) + evening, target.work),
        Stay(at(routine.arrive_home) + evening, midnight + _DAY, target.home),
    ]


def _same_place(a: Place, b: Place) -> bool:
    return distance_m(a.lat, a.lng, b.lat, b.lng) < _SAME_PLACE_M


def _travel(origin: Place, destination: Place) -> timedelta:
    if _same_place(origin, destination):
        return timedelta()
    meters = distance_m(origin.lat, origin.lng, destination.lat, destination.lng)
    minutes = meters / (_TRAVEL_KMH * _M_PER_KM / _MINUTES_PER_HOUR)
    return min(max(timedelta(minutes=minutes), _MIN_TRAVEL), _MAX_TRAVEL)


def _place_before(stays: Sequence[Stay], moment: datetime) -> Place:
    # De dónde sale: el último lugar que empezó antes de ese momento.
    return next(stay.place for stay in reversed(stays) if stay.start <= moment)


def _place_after(stays: Sequence[Stay], moment: datetime) -> Place:
    # A dónde regresa: el lugar donde estaría en ese momento (o el siguiente).
    return next(stay.place for stay in stays if stay.end > moment)


def _with_event(stays: Sequence[Stay], event: Event) -> list[Stay]:
    # La salida tapa lo que hubiera en ese rato, más lo que tarda en llegar y
    # en regresar (esos huecos son los trayectos).
    since = event.start - _travel(_place_before(stays, event.start), event.place)
    until = event.end + _travel(event.place, _place_after(stays, event.end))
    kept: list[Stay] = []
    for stay in stays:
        if stay.end <= since or stay.start >= until:
            kept.append(stay)
            continue
        if stay.start < since:
            kept.append(Stay(stay.start, since, stay.place))
        if stay.end > until:
            kept.append(Stay(until, stay.end, stay.place))
    kept.append(Stay(event.start, event.end, event.place))
    return sorted(kept, key=lambda stay: stay.start)


def itinerary(target: Target, seed: int = SEED) -> tuple[Stay, ...]:
    """Dónde está el número a cada hora del periodo: casa, trabajo, salidas.

    Días hábiles con su horario (``Routine``, movido unos minutos cada día),
    fines de semana en casa y, encima, sus salidas de ``EVENTS`` con el
    tiempo de ir y regresar.

    Args:
        target: El número.
        seed: La semilla de los minutos de cada día.

    Returns:
        Los ratos en un lugar, en orden y sin encimarse; los huecos entre uno
        y otro son trayectos.
    """
    rng = random.Random(f"{seed}:{target.query}:rutina")  # noqa: S311 — demo, no cripto
    stays: list[Stay] = []
    day = PERIOD_START.date()
    while day < PERIOD_END.date():
        if day.weekday() < _SATURDAY:
            stays.extend(_workday(target, day, rng))
        else:
            midnight = datetime.combine(day, time(), MEXICO_CITY)
            stays.append(Stay(midnight, midnight + _DAY, target.home))
        day += _DAY
    for event in sorted(EVENTS, key=lambda item: item.start):
        if target.query in event.queries:
            stays = _with_event(stays, event)
    return tuple(stays)


def automatic_slots(until: datetime, delay: timedelta) -> tuple[datetime, ...]:
    """Las horas programadas de la automática cuya consulta ya terminó en ``until``.

    Usa la misma regla que guarda la app (``EveryRule``: desde, hasta y cada
    cuánto, en hora de pared de la Ciudad de México).

    Args:
        until: Hasta este momento.
        delay: Lo que tarda cada consulta (termina a la hora más esto).

    Returns:
        Las horas, con zona de la Ciudad de México, de la primera a la última.
    """
    rule = EveryRule.validated(AUTOMATIC_START, AUTOMATIC_END, AUTOMATIC_EVERY_MINUTES)
    slots: list[datetime] = []
    for index in range(rule.total()):
        slot = rule.slot(index).replace(tzinfo=MEXICO_CITY)
        if slot + delay > until:
            break
        slots.append(slot)
    return tuple(slots)


def _sightings(event: Event, rng: random.Random) -> list[tuple[str, datetime]]:
    # Por turnos: en cada ronda, uno tras otro a 10 min (ver _ROUND_*).
    found: list[tuple[str, datetime]] = []
    base = event.start + _ROUND_FIRST
    last_turn = _TURN * (len(event.queries) - 1)
    while base + last_turn + _ROUND_MARGIN <= event.end:
        for turn, query in enumerate(event.queries):
            jitter = timedelta(seconds=rng.randint(-_TURN_JITTER_S, _TURN_JITTER_S))
            found.append((query, base + _TURN * turn + jitter))
        base += _ROUND_EVERY
    return found


def _far_from(moment: datetime, others: Iterable[datetime]) -> bool:
    return all(abs(moment - other) >= MIN_GAP for other in others)


def _weight(moment: datetime) -> float:
    hour = moment.astimezone(MEXICO_CITY).hour
    return 1.0 if _DAY_FROM_HOUR <= hour < _DAY_TO_HOUR else _NIGHT_WEIGHT


def _fill(fixed: Sequence[datetime], until: datetime, rng: random.Random) -> list[datetime]:
    chosen = list(fixed)
    span = int((until - PERIOD_START).total_seconds())
    for _ in range(_MAX_TRIES):
        if len(chosen) >= GEOS_PER_NUMBER:
            return chosen
        moment = PERIOD_START + timedelta(seconds=rng.randrange(span))
        if rng.random() <= _weight(moment) and _far_from(moment, chosen):
            chosen.append(moment)
    msg = "No caben 100 geos con 10 min entre ellas: el periodo es muy corto."
    raise PresentationRefusedError(msg)


def _locate(
    stays: Sequence[Stay], starts: Sequence[datetime], moment: datetime, rng: random.Random
) -> tuple[float, float, str, str | None]:
    index = max(bisect_right(starts, moment) - 1, 0)
    stay = stays[index]
    if moment < stay.end or index + 1 == len(stays):
        center, spread = (stay.place.lat, stay.place.lng), stay.place.spread_m
        doing, place = stay.place.kind.value, stay.place.name
    else:
        following = stays[index + 1]
        if _same_place(stay.place, following.place):
            center, spread = (following.place.lat, following.place.lng), following.place.spread_m
            doing, place = following.place.kind.value, following.place.name
        else:
            share = (moment - stay.end) / (following.start - stay.end)
            center = (
                stay.place.lat + (following.place.lat - stay.place.lat) * share,
                stay.place.lng + (following.place.lng - stay.place.lng) * share,
            )
            spread, doing, place = _MOVE_SPREAD_M, "trayecto", None
    x, y = _to_xy(*center)
    lat, lng = _to_latlng(x + rng.gauss(0, spread), y + rng.gauss(0, spread))
    return lat, lng, doing, place


def _times(
    target: Target, until: datetime, delay: timedelta, seed: int
) -> list[tuple[datetime, datetime | None]]:
    rng = random.Random(f"{seed}:{target.query}:horas")  # noqa: S311 — demo, no cripto
    # Primero las de la automática, luego las de las coincidencias (si no
    # chocan con una de la automática) y el resto al azar.
    fixed: list[tuple[datetime, datetime | None]] = []
    if target.query == AUTOMATIC_QUERY:
        fixed = [(slot + delay, slot) for slot in automatic_slots(until, delay)]
    for event in EVENTS:
        if not event.shared:
            continue
        for query, moment in _sightings(event, rng):
            taken = [at for at, _ in fixed]
            if query == target.query and moment <= until and _far_from(moment, taken):
                fixed.append((moment, None))
    if len(fixed) > GEOS_PER_NUMBER:
        msg = f"El número {masked_phone(target.query)} tiene más de 100 geos fijas."
        raise PresentationRefusedError(msg)
    filled = _fill([at for at, _ in fixed], until, rng)
    slots = dict(fixed)
    return sorted((moment, slots.get(moment)) for moment in filled)


def generate_geos(
    until: datetime, *, delay: timedelta = timedelta(), seed: int = SEED
) -> dict[str, tuple[Geo, ...]]:
    """Las 100 geos de cada número, de la más vieja a la más nueva.

    Es una función pura: con la misma semilla y el mismo ``until`` da
    exactamente lo mismo. Ninguna geo es anterior a ``PERIOD_START`` ni
    posterior a ``until`` (ni a ``PERIOD_END``).

    Args:
        until: Hasta cuándo (este momento); si es después de ``PERIOD_END``,
            hasta ``PERIOD_END``.
        delay: Lo que tarda cada consulta de la automática (su geo es la hora
            programada más esto).
        seed: La semilla.

    Returns:
        Por número, sus geos con la antena que lo atendió.

    Raises:
        PresentationRefusedError: Si ``until`` no deja lugar para las 100 geos
            (antes o muy cerca del 03/12/2026).
    """
    until = min(until, PERIOD_END)
    if until <= PERIOD_START:
        msg = "El periodo empieza el 03/12/2026: todavía no hay nada que sembrar."
        raise PresentationRefusedError(msg)
    geos: dict[str, tuple[Geo, ...]] = {}
    for target in TARGETS:
        stays = itinerary(target, seed)
        starts = [stay.start for stay in stays]
        rng = random.Random(f"{seed}:{target.query}:lugares")  # noqa: S311 — demo, no cripto
        fixes = random.Random(f"{seed}:{target.query}:reporte")  # noqa: S311 — demo, no cripto
        found: list[Geo] = []
        for moment, slot in _times(target, until, delay, seed):
            lat, lng, doing, place = _locate(stays, starts, moment, rng)
            antenna, cell_id = serving_antenna(lat, lng)
            fix_lat, fix_lng = reported_position(antenna, fixes)
            found.append(
                Geo(
                    query=target.query,
                    at=moment.astimezone(UTC),
                    lat=fix_lat,
                    lng=fix_lng,
                    cell_id=cell_id,
                    lac=antenna.lac,
                    radius_m=antenna.radius_m,
                    doing=doing,
                    place=place,
                    slot=slot,
                )
            )
        geos[target.query] = tuple(found)
    return geos


# ---------------------------------------------------------------- Lo grabado y la configuración


async def recorded_device(fixture_dir: Path, query: str) -> Location:
    """La compañía y el equipo de un número, según su respuesta grabada.

    Pregunta a la fuente grabada de cada compañía: el número tiene que estar
    en una sola (su compañía; la automática nunca va a las dos).

    Args:
        fixture_dir: La carpeta de las respuestas grabadas (``SOURCE_FIXTURE_DIR``).
        query: El número.

    Returns:
        Su primera respuesta grabada, normalizada (``source``, ``imei``,
        ``device_model``, ``mcc`` y ``mnc``).

    Raises:
        PresentationRefusedError: Si no está grabado en ninguna compañía o
            está en las dos.
    """
    found: list[Location] = []
    for source in LookupSource:
        record = await FixtureLookupSource(fixture_dir).fetch(source, query)
        if record is not None:
            found.append(normalize(query, source, record))
    if len(found) != 1:
        msg = f"{masked_phone(query)} debe estar grabado en una sola compañía."
        raise PresentationRefusedError(msg)
    return found[0]


def location_of(geo: Geo, device: Location) -> Location:
    """Una geo generada como la normaliza el dominio (``normalize``).

    Args:
        geo: La geo (antena y celda).
        device: Compañía y equipo del número (``recorded_device``).

    Returns:
        La ubicación que se guarda en ``lookups.result``, con su enlace a
        Google Maps armado como el de cualquier respuesta.
    """
    record = SourceRecord(
        cell_id=geo.cell_id,
        lac=geo.lac,
        mcc=device.mcc,
        mnc=device.mnc,
        imei=device.imei,
        device_model=device.device_model,
        lat=f"{geo.lat:.{_COORD_DECIMALS}f}",
        lng=f"{geo.lng:.{_COORD_DECIMALS}f}",
        radius_m=geo.radius_m,
        external_url=None,
    )
    return normalize(geo.query, device.source, record)


def check_settings(settings: Settings, *, production_ok: bool) -> None:
    """Revisa que el comando pueda correr con esta configuración.

    Args:
        settings: La configuración del ``.env``.
        production_ok: Si se pasó ``--confirmo-produccion``.

    Raises:
        PresentationRefusedError: En producción sin la bandera, en cualquier
            otro entorno que no sea desarrollo, o si algún número no está en
            ``SOURCE_TEST_NUMBERS`` (su automática sería una consulta real).
    """
    if settings.app_env == "production" and not production_ok:
        msg = (
            "APP_ENV=production: este comando borra y reescribe consultas. "
            "Para correrlo aquí, agrega --confirmo-produccion."
        )
        raise PresentationRefusedError(msg)
    if settings.app_env not in {"development", "production"}:
        msg = "La «Presentación final» solo se arma en desarrollo (o en la VM con la bandera)."
        raise PresentationRefusedError(msg)
    simulated = parse_test_numbers(settings.source_test_numbers)
    real = [masked_phone(query) for query in NUMBERS if query not in simulated]
    if real:
        msg = f"No son números de prueba en SOURCE_TEST_NUMBERS: {', '.join(real)}."
        raise PresentationRefusedError(msg)


def parse_usernames(raw: str) -> tuple[str, ...]:
    """Las personas de ``--usuarios``, sin repetir y en orden.

    Raises:
        PresentationRefusedError: Si no queda ninguna.

    Example:
        >>> parse_usernames(" benji, admin,benji ")
        ('benji', 'admin')
    """
    names = tuple(dict.fromkeys(name.strip() for name in raw.split(",") if name.strip()))
    if not names:
        msg = "Falta --usuarios (por ejemplo, --usuarios benji,admin)."
        raise PresentationRefusedError(msg)
    return names


# ---------------------------------------------------------------- Escritura en la base

_FIND_USER = text(
    "SELECT id, username, display_name, role FROM users "
    "WHERE username = :username AND deleted_at IS NULL"
)
# Si la API tiene ocupada la bitácora, mejor fallar que quedarse esperando.
_LOCK_TIMEOUT = text("SET LOCAL lock_timeout = '10s'")
# Las corridas (y sus correos) de las automáticas de la demo de la persona,
# también las ya borradas, menos la que se acaba de crear.
_DEMO_AUTOMATIC = """
    SELECT a.id FROM automatic_lookups a
    WHERE a.user_id = :user_id AND a.note = :note
      AND a.query = ANY(CAST(:numbers AS text[])) AND a.id <> :keep
"""
_DELETE_NOTICES = text(
    f"""
    DELETE FROM automatic_notices WHERE run_id IN (
        SELECT r.id FROM automatic_lookup_runs r
        WHERE r.automatic_lookup_id IN ({_DEMO_AUTOMATIC})
    )
    """  # noqa: S608 — fragmento fijo de este módulo, no datos.
)
_DELETE_RUNS = text(
    f"""
    DELETE FROM automatic_lookup_runs WHERE automatic_lookup_id IN ({_DEMO_AUTOMATIC})
    """  # noqa: S608 — fragmento fijo de este módulo, no datos.
)
# Sin FORCE el dueño de la tabla (el usuario de la API) se salta la seguridad
# por filas; se vuelve a poner en la misma transacción (ver el docstring).
_UNFORCE = text("ALTER TABLE lookups NO FORCE ROW LEVEL SECURITY")
_FORCE = text("ALTER TABLE lookups FORCE ROW LEVEL SECURITY")
# Los últimos 10 dígitos, la misma regla que la carpeta (cases_repository).
_DIGITS = "right(regexp_replace(l.query, '[^0-9]', '', 'g'), 10)"
_DELETE_LOOKUPS = text(
    f"""
    DELETE FROM lookups l
    WHERE l.user_id = :user_id AND {_DIGITS} = ANY(CAST(:numbers AS text[]))
      AND NOT EXISTS (SELECT 1 FROM automatic_lookup_runs r WHERE r.lookup_id = l.id)
      AND NOT EXISTS (SELECT 1 FROM case_lookups c WHERE c.lookup_id = l.id)
    """  # noqa: S608 — fragmento fijo de este módulo, no datos.
)
_KEPT = text(
    f"""
    SELECT {_DIGITS} AS query, count(*) AS kept FROM lookups l
    WHERE l.user_id = :user_id AND {_DIGITS} = ANY(CAST(:numbers AS text[]))
    GROUP BY 1
    """  # noqa: S608 — fragmento fijo de este módulo, no datos.
)
# La misma fila que escribe ``PostgresLookupLog``, con la hora de la geo. Entra
# por Oráculo: no; IP: no se conoce.
_INSERT_LOOKUP = text(
    """
    INSERT INTO lookups (user_id, source, query, status, result, duration_ms,
                         via_gateway, client_ip, automatic_lookup_id, created_at)
    VALUES (:user_id, :source, :query, :status, CAST(:result AS jsonb), :duration_ms,
            false, NULL, :automatic_id, :at)
    RETURNING id
    """
)
# Como la deja el reloj al terminar (``claim`` + ``finish``): su llave única,
# su hora programada y la consulta que hizo.
_INSERT_RUN = text(
    """
    INSERT INTO automatic_lookup_runs (automatic_lookup_id, user_id, run_key, slot, status,
                                       lookup_id, started_at, finished_at)
    VALUES (:automatic_id, :user_id, :run_key, :slot, :status, :lookup_id, :slot, :finished_at)
    """
)


@dataclass(frozen=True, slots=True)
class NumberSummary:
    """Cómo quedó un número de la carpeta de una persona.

    Attributes:
        query: El número.
        label: Su etiqueta.
        written: Cuántas geos se escribieron.
        kept: Cuántas consultas suyas de antes se conservaron (ver el docstring).
        geos: Cuántas geos ve la carpeta (todas las de la persona).
        first_at: La primera.
        last_at: La última.
    """

    query: str
    label: str
    written: int
    kept: int
    geos: int
    first_at: datetime | None
    last_at: datetime | None


@dataclass(frozen=True, slots=True)
class UserSummary:
    """Lo que quedó para una persona.

    Attributes:
        username: La persona.
        case_id: Su carpeta.
        automatic_id: Su búsqueda automática.
        runs: Cuántas corridas ve la automática (hasta 50, como la pantalla).
        numbers: Cada número.
    """

    username: str
    case_id: int
    automatic_id: int
    runs: int
    numbers: tuple[NumberSummary, ...]


@dataclass(frozen=True, slots=True)
class SeedData:
    """Lo mismo para todas las personas: las geos y el equipo de cada número.

    Attributes:
        geos: Las geos de cada número (``generate_geos``).
        devices: Compañía y equipo de cada número (``recorded_device``).
        duration_ms: Lo que tardó cada consulta (la espera de un número de prueba).
    """

    geos: Mapping[str, Sequence[Geo]]
    devices: Mapping[str, Location]
    duration_ms: int


async def find_users(engine: AsyncEngine, usernames: Sequence[str]) -> list[AuthUser]:
    """Las personas de ``--usuarios``, con su id y su rol de la base.

    Raises:
        PresentationRefusedError: Si alguna no existe (o está borrada).
    """
    found: list[AuthUser] = []
    missing: list[str] = []
    with as_system():
        async with engine.connect() as conn:
            for username in usernames:
                row = (await conn.execute(_FIND_USER, {"username": username})).mappings().first()
                if row is None:
                    missing.append(username)
                    continue
                found.append(
                    AuthUser(row["id"], row["username"], row["display_name"], Role(row["role"]))
                )
    if missing:
        msg = f"No existen en la base: {', '.join(missing)}."
        raise PresentationRefusedError(msg)
    return found


async def _reset_case(cases: ManageCases, user: AuthUser) -> tuple[int, dict[str, str]]:
    # La más reciente de la persona con ese nombre se reusa; si hay otras, se
    # borran (``deleted_at``) para no confundir. Como en demo_final.
    own = [case for case in await cases.visible() if case.own and case.draft.name == CASE_NAME]
    if not own:
        created = await cases.create(user, None, CaseForm(CASE_NAME, CASE_NOTES))
        return created.summary.case_id, {}
    keep, *repeated = own
    # Las etiquetas que la persona les cambió (Benji les puso nombres, como
    # «Pedro»): se conservan al rehacer.
    labels = {
        number.query: number.label
        for number in (await cases.get(keep.case_id)).numbers
        if number.query in NUMBERS and number.label
    }
    for case in repeated:
        await cases.delete(user, None, case.case_id)
    # Abierta antes de quitarle números: una cerrada no deja cambiarlos.
    await cases.update(user, None, keep.case_id, CaseForm(CASE_NAME, CASE_NOTES, CaseStatus.OPEN))
    for query in keep.numbers:
        if query in NUMBERS:
            await cases.remove_number(user, None, keep.case_id, query)
    return keep.case_id, labels


def _follow_form(source: LookupSource) -> AutomaticLookupForm:
    # «Desde, hasta y cada cuánto» (lo único que ofrece la pantalla desde el
    # 06/12/2026), sin correo ni reportes: es una demo.
    return AutomaticLookupForm(
        query=AUTOMATIC_QUERY,
        source=source,
        note="",
        times=(),
        days=(),
        ends_on=None,
        notify_email=False,
        is_active=True,
        mode=ScheduleMode.EVERY,
        every=EveryRequest(AUTOMATIC_START, AUTOMATIC_END, AUTOMATIC_EVERY_MINUTES),
    )


async def _prepare(
    cases: ManageCases, automatic: ManageAutomaticLookups, user: AuthUser, data: SeedData
) -> tuple[int, int]:
    # Las automáticas de la demo que siguen prendidas se borran como en la app
    # (sus corridas se quitan después, con las consultas).
    for item in (await automatic.mine(user)).items:
        stored = item.stored
        if stored.draft.note == AUTOMATIC_NOTE and stored.draft.query in NUMBERS:
            await automatic.delete(user, None, stored.lookup_id)
    case_id, labels = await _reset_case(cases, user)
    # El último que entra sale primero en la carpeta: al revés, para que
    # queden en el orden de TARGETS (6666 arriba).
    for target in reversed(TARGETS):
        label = labels.get(target.query, target.label)
        await cases.add_number(user, None, case_id, target.query, label=label)
    _, view = await cases.follow(
        user, None, case_id, _follow_form(data.devices[AUTOMATIC_QUERY].source)
    )
    return case_id, view.stored.lookup_id


async def _clean(conn: AsyncConnection, user: AuthUser, automatic_id: int) -> dict[str, int]:
    scope = {
        "user_id": user.user_id,
        "numbers": list(NUMBERS),
        "note": AUTOMATIC_NOTE,
        "keep": automatic_id,
    }
    await conn.execute(_LOCK_TIMEOUT)
    await conn.execute(_DELETE_NOTICES, scope)
    await conn.execute(_DELETE_RUNS, scope)
    await conn.execute(_UNFORCE)
    await conn.execute(_DELETE_LOOKUPS, scope)
    await conn.execute(_FORCE)
    rows = await conn.execute(_KEPT, scope)
    return {row["query"]: int(row["kept"]) for row in rows.mappings()}


async def _write(
    conn: AsyncConnection, user: AuthUser, automatic_id: int, data: SeedData
) -> dict[str, int]:
    written: dict[str, int] = {}
    for query, geos in data.geos.items():
        device = data.devices[query]
        for geo in geos:
            location = location_of(geo, device)
            lookup_id = (
                await conn.execute(
                    _INSERT_LOOKUP,
                    {
                        "user_id": user.user_id,
                        "source": device.source.value,
                        "query": query,
                        "status": LookupStatus.FOUND.value,
                        "result": json.dumps(asdict(location), ensure_ascii=False),
                        "duration_ms": data.duration_ms,
                        "automatic_id": automatic_id if geo.slot else None,
                        "at": geo.at,
                    },
                )
            ).scalar_one()
            if geo.slot is not None:
                await conn.execute(
                    _INSERT_RUN,
                    {
                        "automatic_id": automatic_id,
                        "user_id": user.user_id,
                        "run_key": run_key(automatic_id, geo.slot),
                        "slot": geo.slot,
                        "status": RunStatus.of(LookupStatus.FOUND).value,
                        "lookup_id": lookup_id,
                        "finished_at": geo.at,
                    },
                )
        written[query] = len(geos)
    return written


async def seed_user(
    engine: AsyncEngine, user: AuthUser, data: SeedData, now: Callable[[], datetime]
) -> UserSummary:
    """Rehace la carpeta, la automática y las consultas de una persona.

    Args:
        engine: Engine con el contexto de la petición (``create_api_engine``).
        user: La persona (``find_users``).
        data: Las geos y los equipos.
        now: Este momento en la Ciudad de México (para la automática).

    Returns:
        Cómo quedó.
    """
    automatic = ManageAutomaticLookups(PostgresAutomaticLookups(engine), now)
    cases = ManageCases(PostgresCases(engine), automatic)
    with as_user(user):
        case_id, automatic_id = await _prepare(cases, automatic, user, data)
    # Borrar y escribir en una sola transacción, como el sistema (las
    # corridas solo las escribe el reloj): si algo falla, no queda a medias.
    with as_system():
        async with engine.begin() as conn:
            kept = await _clean(conn, user, automatic_id)
            written = await _write(conn, user, automatic_id, data)
    with as_user(user):
        # Los tres prendidos en el mapa, con 6666 de principal.
        await cases.save_view(case_id, NUMBERS, NUMBERS[0])
        detail = await cases.get(case_id)
        runs = await automatic.runs(automatic_id)
    by_query = {number.query: number for number in detail.numbers}
    return UserSummary(
        username=user.username,
        case_id=case_id,
        automatic_id=automatic_id,
        runs=len(runs),
        numbers=tuple(
            NumberSummary(
                query=target.query,
                label=by_query[target.query].label,
                written=written.get(target.query, 0),
                kept=kept.get(target.query, 0),
                geos=by_query[target.query].geos,
                first_at=by_query[target.query].first_at,
                last_at=by_query[target.query].last_at,
            )
            for target in TARGETS
        ),
    )


async def run(
    settings: Settings, usernames: Sequence[str], *, production_ok: bool, now: datetime
) -> list[UserSummary]:
    """Arma la «Presentación final» de cada persona en la base de ``settings``.

    Args:
        settings: La configuración del ``.env``.
        usernames: Las personas (``parse_usernames``).
        production_ok: Si se pasó ``--confirmo-produccion``.
        now: Este momento (con zona); ninguna geo queda después.

    Returns:
        Lo que quedó para cada persona.

    Raises:
        PresentationRefusedError: Por la configuración, las personas o los
            datos grabados.
    """
    check_settings(settings, production_ok=production_ok)
    duration_ms = round(settings.source_test_delay_seconds * 1000)
    data = SeedData(
        geos=generate_geos(now, delay=timedelta(milliseconds=duration_ms)),
        devices={
            query: await recorded_device(settings.source_fixture_dir, query) for query in NUMBERS
        },
        duration_ms=duration_ms,
    )
    engine = create_api_engine(settings.database_url())
    try:
        users = await find_users(engine, usernames)
        summaries = [
            await seed_user(engine, user, data, lambda: datetime.now(MEXICO_CITY)) for user in users
        ]
        async with httpx2.AsyncClient(follow_redirects=False) as client:
            devices = build_device_lookup(settings, engine, client, lambda: datetime.now(UTC))
            imeis = [device.imei for device in data.devices.values() if device.imei]
            complete = await arm_device_profiles(devices.run, imeis)
            await devices.shutdown()
        logger.info(
            "Fichas de los equipos de la presentación",
            extra={"devices": len(imeis), "device_complete": complete},
        )
        return summaries
    finally:
        await engine.dispose()


def _when(moment: datetime | None) -> str:
    return "—" if moment is None else f"{moment.astimezone(MEXICO_CITY):%d/%m %H:%M}"


def summary_text(summaries: Sequence[UserSummary]) -> str:
    """El resumen para quien corre el comando (los números van tapados).

    Example:
        >>> summary_text([])
        ''
    """
    lines: list[str] = []
    for summary in summaries:
        lines.append(
            f"«{CASE_NAME}» de {summary.username}: carpeta {summary.case_id}, "
            f"automática {summary.automatic_id} con {summary.runs} corridas"
        )
        for number in summary.numbers:
            kept = f" (+{number.kept} de antes)" if number.kept else ""
            lines.append(
                f"  {masked_phone(number.query)}  {number.label:<26} "
                f"{number.written} escritas{kept}, {number.geos} geos en la carpeta, "
                f"{_when(number.first_at)} → {_when(number.last_at)}"
            )
    return "".join(f"{line}\n" for line in lines)


def _arguments(argv: Sequence[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="python -m scripts.presentacion_final",
        description="Crea o rehace la carpeta «Presentación final» de cada persona.",
    )
    parser.add_argument(
        "--usuarios", default="", help="Personas separadas por comas (benji,admin)."
    )
    parser.add_argument(
        "--confirmo-produccion",
        action="store_true",
        help="Necesario con APP_ENV=production (la VM): borra y reescribe consultas.",
    )
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    """Punto de entrada de ``python -m scripts.presentacion_final``.

    Returns:
        0 si quedó; 2 si el comando se negó (dice por qué en la salida de error).
    """
    arguments = _arguments(argv)
    settings = get_settings()
    configure_logging(settings.log_level)
    try:
        summaries = asyncio.run(
            run(
                settings,
                parse_usernames(arguments.usuarios),
                production_ok=arguments.confirmo_produccion,
                now=datetime.now(UTC),
            )
        )
    except PresentationRefusedError as error:
        # El motivo es para quien corre el comando, no un log.
        sys.stderr.write(f"No se armó la «{CASE_NAME}»: {error}\n")
        return 2
    # El resumen es la salida del comando (lo pidió Benji), no un log.
    sys.stdout.write(summary_text(summaries))
    return 0


if __name__ == "__main__":
    sys.exit(main())
