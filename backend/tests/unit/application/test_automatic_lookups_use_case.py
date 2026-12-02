"""Mis búsquedas automáticas (``ManageAutomaticLookups``)."""

from dataclasses import replace
from datetime import date, datetime

import pytest

from app.application.clock import MEXICO_CITY
from app.application.use_cases.automatic_lookups import (
    ACTION_CREATED,
    ACTION_DELETED,
    ACTION_PAUSED,
    ACTION_RESUMED,
    ACTION_UPDATED,
    AutomaticLookupForm,
    ManageAutomaticLookups,
)
from app.domain.access import AuthUser, Role
from app.domain.errors import NotFoundError, ScheduleValidationError
from app.domain.lookup import LookupSource
from tests.unit.fake_automatic import FakeAutomaticStore

pytestmark = pytest.mark.anyio

NOW = datetime(2026, 12, 1, 8, 0, tzinfo=MEXICO_CITY)
ANA = AuthUser(5, "ana", "Ana", Role.USER)
BENJI = AuthUser(1, "benji", "Benji", Role.SUPERUSER)
FORM = AutomaticLookupForm(
    query="55 5000 5088",
    source=LookupSource.A,
    note="Caso 123",
    times=(420, 900, 1380),
    days=(),
    ends_on=date(2026, 12, 7),
    notify_email=True,
    is_active=True,
)


def cdmx(day: int, hour: int) -> datetime:
    return datetime(2026, 12, day, hour, 0, tzinfo=MEXICO_CITY)


@pytest.fixture
def store() -> FakeAutomaticStore:
    return FakeAutomaticStore(NOW)


@pytest.fixture
def manage(store: FakeAutomaticStore) -> ManageAutomaticLookups:
    return ManageAutomaticLookups(store, lambda: store.now)


async def test_crear_dice_las_proximas_y_cuantas_consultas_gastara(
    manage: ManageAutomaticLookups, store: FakeAutomaticStore
) -> None:
    view = await manage.create(ANA, "198.51.100.7", FORM)

    assert view.stored.draft.query == "5550005088"
    assert view.upcoming == (cdmx(1, 15), cdmx(1, 23), cdmx(2, 7))
    assert view.total_runs == 20
    assert view.runs_per_day == 3
    assert view.expired is False
    [audit] = store.audits
    assert audit.action == ACTION_CREATED
    assert audit.actor.user_id == "ana"
    assert audit.payload["numero"] == "55 •••• 5088"
    assert "5550005088" not in str(audit.payload)


async def test_no_deja_pasar_del_tope_diario_pero_al_superusuario_si(
    manage: ManageAutomaticLookups,
) -> None:
    eight = replace(FORM, times=tuple(range(0, 8 * 60, 60)))
    await manage.create(ANA, None, eight)
    await manage.create(ANA, None, replace(FORM, times=(600, 720)))  # 10 al día

    with pytest.raises(ScheduleValidationError, match="hasta 12"):
        await manage.create(ANA, None, FORM)
    await manage.create(BENJI, None, FORM)


async def test_la_lista_trae_el_tope_de_cada_rol(manage: ManageAutomaticLookups) -> None:
    await manage.create(BENJI, None, FORM)

    mine = await manage.mine(BENJI)

    assert (mine.daily_runs, mine.daily_limit) == (3, 48)
    assert len(mine.items) == 1
    assert (await manage.mine(ANA)).daily_limit == 12


async def test_pausar_y_volver_a_prender_quedan_en_la_auditoria(
    manage: ManageAutomaticLookups, store: FakeAutomaticStore
) -> None:
    created = await manage.create(ANA, None, FORM)
    lookup_id = created.stored.lookup_id

    paused = await manage.update(ANA, None, lookup_id, replace(FORM, is_active=False))
    store.now = cdmx(1, 16)
    resumed = await manage.update(ANA, None, lookup_id, FORM)
    changed = await manage.update(ANA, None, lookup_id, replace(FORM, note="Otro"))

    assert paused.upcoming == ()
    assert paused.total_runs == 0
    assert resumed.upcoming[0] == cdmx(1, 23)
    assert [audit.action for audit in store.audits] == [
        ACTION_CREATED,
        ACTION_PAUSED,
        ACTION_RESUMED,
        ACTION_UPDATED,
    ]
    # Solo al volver a prender cuenta desde ahora; cambiar la nota no.
    assert store.restarts == [False, True, False]
    assert changed.stored.draft.note == "Otro"


async def test_cambiar_las_horas_reinicia_su_horario(
    manage: ManageAutomaticLookups, store: FakeAutomaticStore
) -> None:
    created = await manage.create(ANA, None, FORM)

    await manage.update(ANA, None, created.stored.lookup_id, replace(FORM, times=(600,)))

    assert store.restarts == [True]


async def test_cambiar_o_borrar_una_que_no_existe_es_404(manage: ManageAutomaticLookups) -> None:
    with pytest.raises(NotFoundError):
        await manage.update(ANA, None, 99, FORM)
    with pytest.raises(NotFoundError):
        await manage.delete(ANA, None, 99)
    with pytest.raises(NotFoundError):
        await manage.runs(99)


async def test_borrar_deja_su_registro(
    manage: ManageAutomaticLookups, store: FakeAutomaticStore
) -> None:
    created = await manage.create(ANA, None, FORM)

    await manage.delete(ANA, "198.51.100.7", created.stored.lookup_id)

    assert store.audits[-1].action == ACTION_DELETED
    assert (await manage.mine(ANA)).items == ()


async def test_una_que_ya_termino_no_tiene_proximas(
    manage: ManageAutomaticLookups, store: FakeAutomaticStore
) -> None:
    created = await manage.create(ANA, None, replace(FORM, ends_on=date(2026, 12, 1)))
    store.now = cdmx(2, 8)

    view = manage.view(store.items[created.stored.lookup_id])

    assert view.expired is True
    assert (view.upcoming, view.total_runs) == ((), 0)


async def test_las_corridas_de_una_propia(
    manage: ManageAutomaticLookups, store: FakeAutomaticStore
) -> None:
    created = await manage.create(ANA, None, FORM)

    assert await manage.runs(created.stored.lookup_id) == []
