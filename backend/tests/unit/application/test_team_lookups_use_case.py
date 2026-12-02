"""Ver las búsquedas de todos (``ReadTeamLookups``), con todo en memoria."""

from datetime import UTC, date, datetime

import pytest

from app.application.use_cases.team_lookups import (
    ACTION_EXPORTED,
    ACTION_VIEWED,
    ReadTeamLookups,
)
from app.domain.access import AuthUser, Role
from app.domain.errors import ForbiddenError
from app.domain.lookup import LookupSource, LookupStatus
from app.domain.lookup_history import LookupRecord
from app.domain.team_lookups import (
    LookupOrigin,
    ReviewPurpose,
    TeamLookupFilters,
    TeamLookupRecord,
)
from tests.unit.fake_team_lookups import FakeTeamLookups

pytestmark = pytest.mark.anyio

BENJI = AuthUser(1, "benji", "Benji", Role.SUPERUSER)
ANA = AuthUser(2, "ana", "Ana", Role.USER)
PEPE = AuthUser(3, "pepe", "Pepe", Role.USER)


def _item(
    lookup_id: int,
    who: AuthUser,
    status: LookupStatus = LookupStatus.FOUND,
    *,
    query: str = "5550000001",
    when: datetime = datetime(2026, 12, 1, 18, tzinfo=UTC),
    automatic: bool = False,
) -> TeamLookupRecord:
    return TeamLookupRecord(
        record=LookupRecord(
            lookup_id=lookup_id,
            created_at=when,
            source=LookupSource.A,
            query=query,
            status=status,
            result=None,
            duration_ms=1000,
            automatic=automatic,
        ),
        user_id=who.user_id,
        username=who.username,
        display_name=who.display_name,
        via_gateway=True,
    )


@pytest.fixture
def store() -> FakeTeamLookups:
    return FakeTeamLookups(
        [
            _item(4, PEPE, LookupStatus.SOURCE_ERROR, query="5560000001"),
            _item(3, ANA, LookupStatus.NOT_FOUND, automatic=True),
            _item(2, ANA),
            _item(1, PEPE, when=datetime(2026, 11, 20, 18, tzinfo=UTC)),
        ]
    )


async def test_un_usuario_normal_no_ve_nada_ni_deja_registro(store: FakeTeamLookups) -> None:
    reader = ReadTeamLookups(store)

    with pytest.raises(ForbiddenError):
        await reader.page(ANA, TeamLookupFilters())

    assert store.asked == []
    assert store.reviews == []


async def test_la_primera_pagina_registra_la_revision_y_trae_el_resumen(
    store: FakeTeamLookups,
) -> None:
    reader = ReadTeamLookups(store)

    page = await reader.page(BENJI, TeamLookupFilters(), ip="198.51.100.7")

    assert [i.record.lookup_id for i in page.items] == [4, 3, 2, 1]
    assert page.next_before is None
    [(entry, entity)] = store.reviews
    assert (entry.actor.user_id, entry.actor.ip, entry.action) == (
        "benji",
        "198.51.100.7",
        ACTION_VIEWED,
    )
    assert (entry.payload, entity) == ({}, "")
    assert page.summary is not None
    ana = next(p for p in page.summary if p.username == "ana")
    assert (ana.total, ana.found, ana.not_found, ana.automatic) == (2, 1, 1, 1)


async def test_las_paginas_siguientes_no_repiten_registro_ni_resumen(
    store: FakeTeamLookups,
) -> None:
    reader = ReadTeamLookups(store)

    first = await reader.page(BENJI, TeamLookupFilters(), limit=2)
    second = await reader.page(BENJI, TeamLookupFilters(), before=first.next_before, limit=2)

    assert [i.record.lookup_id for i in first.items] == [4, 3]
    assert first.next_before == 3
    assert [i.record.lookup_id for i in second.items] == [2, 1]
    assert second.next_before is None
    assert second.summary is None
    assert len(store.reviews) == 1
    assert store.summaries == 1
    # Pide una de más para saber si hay otra página.
    assert store.asked[0][3] == 3


async def test_filtra_y_registra_los_filtros_con_la_persona(store: FakeTeamLookups) -> None:
    reader = ReadTeamLookups(store)
    filters = TeamLookupFilters(
        user_id=ANA.user_id,
        statuses=(LookupStatus.NOT_FOUND,),
        origin=LookupOrigin.AUTOMATIC,
    )

    page = await reader.page(BENJI, filters)

    assert [i.record.lookup_id for i in page.items] == [3]
    [(entry, entity)] = store.reviews
    assert entity == "2"
    assert entry.payload == {"persona": 2, "estados": ["not_found"], "origen": "automatic"}


async def test_las_fechas_se_convierten_en_hora_de_la_ciudad_de_mexico(
    store: FakeTeamLookups,
) -> None:
    reader = ReadTeamLookups(store)

    page = await reader.page(
        BENJI, TeamLookupFilters(date_from=date(2026, 11, 20), date_to=date(2026, 11, 20))
    )

    assert [i.record.lookup_id for i in page.items] == [1]
    _, window, _, _ = store.asked[0]
    assert window == (
        datetime(2026, 11, 20, 6, tzinfo=UTC),
        datetime(2026, 11, 21, 6, tzinfo=UTC),
    )


async def test_exportar_se_registra_aparte(store: FakeTeamLookups) -> None:
    reader = ReadTeamLookups(store)

    await reader.page(BENJI, TeamLookupFilters(digits="5560"), purpose=ReviewPurpose.EXPORT)

    [(entry, _)] = store.reviews
    assert entry.action == ACTION_EXPORTED
    assert entry.payload == {"numero": "5560"}
