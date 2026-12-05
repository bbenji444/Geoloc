"""El historial propio por páginas (``ReadLookupHistory``)."""

from datetime import UTC, datetime

import pytest

from app.application.use_cases.lookup_history import ReadLookupHistory
from app.domain.lookup import LookupSource, LookupStatus
from app.domain.lookup_history import (
    MAX_PAGE_SIZE,
    HistoryOutcome,
    HistoryQuery,
    LookupRecord,
)
from tests.unit.fake_lookup import FakeHistory

pytestmark = pytest.mark.anyio

WHEN = datetime(2026, 11, 29, 12, 0, tzinfo=UTC)


def _record(lookup_id: int, status: LookupStatus = LookupStatus.FOUND) -> LookupRecord:
    return LookupRecord(
        lookup_id=lookup_id,
        created_at=WHEN,
        source=LookupSource.A,
        query="5550000001",
        status=status,
        result=None,
        duration_ms=1000,
    )


async def test_pide_una_de_mas_para_saber_si_hay_otra_pagina() -> None:
    store = FakeHistory([_record(i) for i in range(5, 0, -1)])

    page = await ReadLookupHistory(store).page(HistoryQuery(limit=2))

    assert [item.lookup_id for item in page.items] == [5, 4]
    assert page.next_before == 4
    assert store.asked[0][1] == 3


async def test_la_ultima_pagina_no_trae_cursor() -> None:
    store = FakeHistory([_record(i) for i in range(5, 0, -1)])

    page = await ReadLookupHistory(store).page(HistoryQuery(before=3, limit=2))

    assert [item.lookup_id for item in page.items] == [2, 1]
    assert page.next_before is None


async def test_el_filtro_de_ubicacion_llega_al_almacen() -> None:
    store = FakeHistory([_record(3), _record(2, LookupStatus.NOT_FOUND), _record(1)])

    page = await ReadLookupHistory(store).page(HistoryQuery(located=True))

    assert [item.lookup_id for item in page.items] == [3, 1]
    assert store.asked[0][0].located is True


async def test_el_tamano_de_pagina_tiene_tope() -> None:
    store = FakeHistory([])

    await ReadLookupHistory(store).page(HistoryQuery(limit=10_000))

    assert store.asked[0][1] == MAX_PAGE_SIZE + 1


async def test_los_filtros_de_compania_y_resultado_llegan_al_almacen() -> None:
    altan = LookupRecord(
        lookup_id=4,
        created_at=WHEN,
        source=LookupSource.B,
        query="5550000004",
        status=LookupStatus.NOT_FOUND,
        result=None,
        duration_ms=1000,
    )
    store = FakeHistory([altan, _record(3), _record(2, LookupStatus.SOURCE_ERROR), _record(1)])

    failures_a = await ReadLookupHistory(store).page(
        HistoryQuery(source=LookupSource.A, outcome=HistoryOutcome.FAILURE)
    )
    successes = await ReadLookupHistory(store).page(HistoryQuery(outcome=HistoryOutcome.SUCCESS))

    assert [item.lookup_id for item in failures_a.items] == [2]
    assert [item.lookup_id for item in successes.items] == [3, 1]
    assert store.asked[0][0].source is LookupSource.A
