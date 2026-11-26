"""Hacer una consulta (``RunLookup``) con la fuente, la bitácora y el freno en memoria."""

import logging

import pytest

from app.application.use_cases.lookup import LookupRequest, RunLookup
from app.domain.access import AuthUser, Role
from app.domain.errors import InvalidRequestError
from app.domain.lookup import (
    LookupEntry,
    LookupSource,
    LookupStatus,
    SourceRecord,
    SourceUnavailableError,
    TooManyLookupsError,
)

pytestmark = pytest.mark.anyio

ANA = AuthUser(2, "ana", "Ana", Role.USER)
SECRET_QUERY = "REF-SECRETO-77"


class FakeSource:
    def __init__(self, records: dict[str, SourceRecord], *, fail: bool = False) -> None:
        self.records = records
        self.fail = fail
        self.asked: list[tuple[LookupSource, str]] = []

    async def fetch(self, source: LookupSource, query: str) -> SourceRecord | None:
        self.asked.append((source, query))
        if self.fail:
            msg = "La fuente no respondió."
            raise SourceUnavailableError(msg, source=source)
        return self.records.get(query)


class FakeLog:
    def __init__(self) -> None:
        self.entries: list[LookupEntry] = []

    async def record(self, entry: LookupEntry) -> int:
        self.entries.append(entry)
        return len(self.entries)


class FakeLimiter:
    def __init__(self, allowed: bool = True) -> None:
        self.allowed = allowed
        self.counted: list[str] = []

    async def allow(self, username: str) -> bool:
        self.counted.append(username)
        return self.allowed


class FakeClock:
    def __init__(self) -> None:
        self.now = 100.0

    def __call__(self) -> float:
        # Cada lectura avanza 25 ms: la consulta «tarda» 25 ms.
        value = self.now
        self.now += 0.025
        return value


def _world(
    records: dict[str, SourceRecord] | None = None, *, fail: bool = False, allowed: bool = True
) -> tuple[RunLookup, FakeSource, FakeLog, FakeLimiter]:
    source = FakeSource(records or {}, fail=fail)
    log = FakeLog()
    limiter = FakeLimiter(allowed)
    return RunLookup(source, log, limiter, FakeClock()), source, log, limiter


async def test_con_coordenadas_queda_found_y_en_la_bitacora() -> None:
    record = SourceRecord(label="Nodo A3522", lat="19.4234", lng="-99.1252")
    run, source, log, _ = _world({"REF-1001": record})

    outcome = await run.run(
        ANA, LookupRequest(LookupSource.A, "  REF-1001 ", via_gateway=True, client_ip="10.0.0.9")
    )

    assert outcome.status is LookupStatus.FOUND
    assert outcome.lookup_id == 1
    assert outcome.location is not None
    assert (outcome.location.lat, outcome.location.lng) == (19.4234, -99.1252)
    assert source.asked == [(LookupSource.A, "REF-1001")]
    [entry] = log.entries
    assert entry.user == ANA
    assert entry.query == "REF-1001"
    assert entry.status is LookupStatus.FOUND
    assert entry.result == outcome.location
    assert entry.duration_ms == 25
    assert entry.via_gateway is True
    assert entry.client_ip == "10.0.0.9"


async def test_sin_coordenadas_nunca_cero_cero() -> None:
    run, _, log, _ = _world({"REF-1002": SourceRecord(label="Nodo sin punto", lat="", lng="")})

    outcome = await run.run(ANA, LookupRequest(LookupSource.B, "REF-1002"))

    assert outcome.status is LookupStatus.FOUND_WITHOUT_COORDINATES
    assert outcome.location is not None
    assert (outcome.location.lat, outcome.location.lng) == (None, None)
    assert log.entries[0].status is LookupStatus.FOUND_WITHOUT_COORDINATES


async def test_sin_resultados_queda_not_found_y_se_registra() -> None:
    run, _, log, _ = _world()

    outcome = await run.run(ANA, LookupRequest(LookupSource.A, "REF-9999"))

    assert outcome.status is LookupStatus.NOT_FOUND
    assert outcome.location is None
    assert [e.status for e in log.entries] == [LookupStatus.NOT_FOUND]


async def test_si_la_fuente_falla_igual_queda_en_la_bitacora() -> None:
    run, _, log, _ = _world(fail=True)

    with pytest.raises(SourceUnavailableError):
        await run.run(ANA, LookupRequest(LookupSource.B, "REF-1001"))

    [entry] = log.entries
    assert entry.status is LookupStatus.SOURCE_ERROR
    assert entry.result is None


async def test_el_freno_corta_antes_de_preguntar_a_la_fuente() -> None:
    run, source, log, limiter = _world(allowed=False)

    with pytest.raises(TooManyLookupsError):
        await run.run(ANA, LookupRequest(LookupSource.A, "REF-1001"))

    assert limiter.counted == ["ana"]
    assert source.asked == []
    assert log.entries == []


async def test_identificador_vacio_no_se_consulta_ni_cuenta() -> None:
    run, source, _, limiter = _world()

    with pytest.raises(InvalidRequestError):
        await run.run(ANA, LookupRequest(LookupSource.A, "   "))

    assert source.asked == []
    assert limiter.counted == []


async def test_el_identificador_nunca_va_al_log(caplog: pytest.LogCaptureFixture) -> None:
    run, _, _, _ = _world({SECRET_QUERY: SourceRecord(lat=19.4, lng=-99.1)})
    caplog.set_level(logging.DEBUG)

    await run.run(ANA, LookupRequest(LookupSource.A, SECRET_QUERY))

    assert caplog.records
    for record in caplog.records:
        assert SECRET_QUERY not in record.getMessage()
        assert SECRET_QUERY not in str(record.__dict__)
