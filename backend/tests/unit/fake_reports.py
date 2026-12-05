"""Reportes en memoria (para pruebas) y una carpeta de ejemplo con datos inventados.

- ``FakeReportStore``: la consulta propia y la bitácora, como la base.
- ``CapturingDocuments``: guarda el ``ReportData`` que le pasan y devuelve
  un archivo falso (las pruebas del caso de uso no dibujan).
- ``sample_world``: una carpeta con dos números de prueba (5550006666 y
  5550007777), trayectos en la Ciudad de México, una consulta sin
  coordenadas, una automática, un seguimiento y la ficha de un equipo con foto.
  Ningún dato es real. Cada número trae todas sus consultas (Benji,
  04/12/2026): ya no hay consultas «antes del caso».
- ``add_newest``: le agrega a esa carpeta otro número de prueba, arriba,
  como el más reciente.
"""

import base64
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, timedelta

from app.application.audit import Actor, AuditEntry
from app.application.ports.cases import CaseFollow
from app.application.ports.reports import ReportData, ReportDocumentsPort
from app.application.use_cases.reports import GenerateReports
from app.domain.cases import CaseDraft, TrackPoint
from app.domain.devices import (
    DeviceImage,
    DeviceProfile,
    ImageCredit,
    SourceRef,
    SpecItem,
    SpecSection,
    TacEntry,
)
from app.domain.lookup import Location, LookupSource, LookupStatus
from app.domain.lookup_history import LookupRecord
from tests.unit.fake_cases import FakeCaseStore
from tests.unit.fake_devices import FakeCache, FakeDirectory

NOW = datetime(2026, 12, 2, 21, 30, tzinfo=UTC)
DEMO_NUMBER = "5550006666"
# Otro número de prueba (``SOURCE_TEST_NUMBERS``): nunca uno real.
OTHER_NUMBER = "5550007777"
# Un tercero de prueba, para agregarlo a la carpeta (``add_newest``).
NEW_NUMBER = "5550008888"
# IMEI inventados: solo importa el TAC (los 8 primeros dígitos).
DEMO_IMEI = "35000011123456"
DEMO_TAC = "35000011"
OTHER_IMEI = "86000022123456"
OTHER_TAC = "86000022"
LOOKUP_ID = 41
# Un PNG de 1×1 px: WeasyPrint lo tiene que poder leer como data:.
TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
)
_START = datetime(2026, 12, 1, 15, 0, tzinfo=UTC)
_RADIUS_M = 650.0
_SETUP = AuditEntry(Actor("ana", None), "prueba", {})


@dataclass
class FakeReportStore:
    """La consulta propia y la bitácora de los reportes, en memoria."""

    lookups: dict[int, LookupRecord] = field(default_factory=dict)
    records: list[tuple[AuditEntry, str, int]] = field(default_factory=list)

    async def lookup(self, lookup_id: int) -> LookupRecord | None:
        return self.lookups.get(lookup_id)

    async def record(self, audit: AuditEntry, entity_type: str, entity_id: int) -> None:
        self.records.append((audit, entity_type, entity_id))


@dataclass
class CapturingDocuments:
    """Guarda lo que se le pide dibujar y devuelve un archivo de mentira."""

    seen: list[ReportData] = field(default_factory=list)

    def pdf(self, data: ReportData) -> bytes:
        self.seen.append(data)
        return b"%PDF-falso"

    def html(self, data: ReportData) -> str:
        self.seen.append(data)
        return "<!doctype html><title>falso</title>"


def point(
    lookup_id: int,
    minutes: int,
    lat: float | None,
    lng: float | None,
    *,
    source: LookupSource = LookupSource.A,
    imei: str | None = DEMO_IMEI,
    automatic: bool = False,
) -> TrackPoint:
    """Una parada inventada, ``minutes`` después del 01/12/2026 09:00 (CDMX)."""
    located = lat is not None
    return TrackPoint(
        lookup_id=lookup_id,
        at=_START + timedelta(minutes=minutes),
        source=source,
        status=LookupStatus.FOUND if located else LookupStatus.FOUND_WITHOUT_COORDINATES,
        lat=lat,
        lng=lng,
        radius_m=_RADIUS_M if located else None,
        cell_id=f"33{lookup_id:04d}",
        automatic=automatic,
        lac="1201",
        mcc="334",
        mnc="020" if source is LookupSource.A else "140",
        imei=imei,
        device_model="Ejemplo X1" if imei == DEMO_IMEI else None,
    )


@dataclass
class SampleWorld:
    """Todo lo de la carpeta de ejemplo, listo para ``GenerateReports``."""

    cases: FakeCaseStore
    store: FakeReportStore
    cache: FakeCache
    directory: FakeDirectory
    documents: CapturingDocuments
    case_id: int

    def reports(self, documents: ReportDocumentsPort | None = None) -> GenerateReports:
        """El caso de uso con estas piezas (o con otro dibujante)."""
        return GenerateReports(
            cases=self.cases,
            store=self.store,
            device_cache=self.cache,
            tac_directory=self.directory,
            documents=documents or self.documents,
            clock=lambda: NOW,
        )


async def sample_world() -> SampleWorld:
    """Una carpeta propia con dos números, sus trayectos y una consulta suelta."""
    cases = FakeCaseStore()
    notes = "Seguimiento de prueba con datos inventados.\n\nSegunda nota: «Ñandú», acentos y <b>."
    case_id = await cases.create_case(CaseDraft("Robo en Coyoacán <prueba>", notes), _SETUP)
    await cases.add_number(case_id, DEMO_NUMBER, "Sospechoso 1", _SETUP)
    await cases.add_number(case_id, OTHER_NUMBER, "Acompañante", _SETUP)
    await cases.set_follow(case_id, DEMO_NUMBER, 9, _SETUP)
    stored = cases.items[case_id]
    demo = replace(
        stored.numbers[DEMO_NUMBER],
        added_at=_START + timedelta(minutes=70),
        follow=CaseFollow(9, (540, 660, 780), "2026-12-07", True),
    )
    other = replace(stored.numbers[OTHER_NUMBER], added_at=_START + timedelta(minutes=60))
    # Del más nuevo al más viejo, como los devuelve la base (``_NUMBERS``)
    # y como los lista «Casos»: el de prueba va arriba, así que es el «A».
    stored.numbers = {DEMO_NUMBER: demo, OTHER_NUMBER: other}
    cases.points[DEMO_NUMBER] = [
        point(101, 0, 19.3467, -99.1617),
        point(102, 35, 19.3554, -99.1630),
        point(103, 70, None, None),
        point(104, 95, 19.3700, -99.1650, automatic=True),
        point(105, 140, 19.3905, -99.1712, source=LookupSource.B),
        point(106, 200, 19.4040, -99.1700),
    ]
    cases.points[OTHER_NUMBER] = [
        point(201, 10, 19.3500, -99.1500, imei=OTHER_IMEI, source=LookupSource.B),
        point(202, 80, 19.3620, -99.1560, imei=OTHER_IMEI, source=LookupSource.B),
        point(203, 150, 19.3790, -99.1580, imei=OTHER_IMEI, source=LookupSource.B),
    ]
    cache = FakeCache()
    profile = DeviceProfile(
        tac=DEMO_TAC,
        found=True,
        fetched_at=NOW,
        brand="Ejemplo",
        name="X1 Pro",
        model_code="EJ-X1P",
        year=2025,
        sections=(
            SpecSection(
                "Pantalla",
                (SpecItem("Tamaño", "6.7 in"), SpecItem("Resolución", "2400 × 1080")),
            ),
            SpecSection("Batería", (SpecItem("Capacidad", "5000 mAh"),)),
        ),
        sources=(SourceRef("Wikipedia", "https://es.wikipedia.org/wiki/Ejemplo"),),
        image_credit=ImageCredit("Autora de prueba", "CC BY-SA 4.0", "https://commons.org/x"),
    )
    await cache.save(profile, DeviceImage(TINY_PNG, "image/png"))
    directory = FakeDirectory(
        NOW, [TacEntry(OTHER_TAC, "OTRA MARCA", "OTRA MARCA MODELO Z", None, 2024, None, "lista")]
    )
    store = FakeReportStore()
    store.lookups[LOOKUP_ID] = LookupRecord(
        lookup_id=LOOKUP_ID,
        created_at=_START,
        source=LookupSource.A,
        query="55 5000 6666",
        status=LookupStatus.FOUND,
        result=Location(
            query="55 5000 6666",
            source=LookupSource.A,
            cell_id="330101",
            lac="1201",
            mcc="334",
            mnc="020",
            imei=DEMO_IMEI,
            device_model="Ejemplo X1",
            lat=19.3467,
            lng=-99.1617,
            radius_m=_RADIUS_M,
            external_url=None,
        ),
        duration_ms=850,
        automatic=False,
    )
    return SampleWorld(cases, store, cache, directory, CapturingDocuments(), case_id)


async def add_newest(world: SampleWorld, query: str, label: str) -> None:
    """Agrega un número a la carpeta de ejemplo después de los demás.

    Queda arriba, como lo devuelve la base (``added_at`` más reciente
    primero): ``FakeCaseStore`` guarda los números en el orden en que
    llegan, así que aquí se acomodan del más nuevo al más viejo. Trae dos
    consultas con coordenadas y sin IMEI.
    """
    await world.cases.add_number(world.case_id, query, label, _SETUP)
    stored = world.cases.items[world.case_id]
    newest = replace(stored.numbers[query], added_at=_START + timedelta(minutes=80))
    stored.numbers = {query: newest} | {
        other: number for other, number in stored.numbers.items() if other != query
    }
    stored.summary = replace(stored.summary, numbers=tuple(stored.numbers))
    world.cases.points[query] = [
        point(301, 20, 19.3600, -99.1550, imei=None),
        point(302, 90, 19.3680, -99.1590, imei=None),
    ]
