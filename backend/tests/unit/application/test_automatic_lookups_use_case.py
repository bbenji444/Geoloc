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
from app.domain.automatic_plan import IntervalRequest, ScheduleMode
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


def cdmx(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 12, day, hour, minute, tzinfo=MEXICO_CITY)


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


# --- Cada X minutos y rango de fechas (ADR-0006) -------------------------------

# El ejemplo de Benji: los jueves, cada 30 minutos desde las 14:00, 6 veces.
THURSDAYS = replace(
    FORM,
    times=(),
    days=(4,),
    ends_on=date(2026, 12, 31),
    mode=ScheduleMode.INTERVAL,
    interval=IntervalRequest(840, 30, count=6),
)
# Del 4 al 8 de diciembre, cada 20 minutos de 09:00 a 13:00.
RANGE = replace(
    THURSDAYS,
    days=(),
    starts_on=date(2026, 12, 4),
    ends_on=date(2026, 12, 8),
    interval=IntervalRequest(540, 20, until=780),
)


async def test_crear_cada_30_minutos_dice_sus_proximas(
    manage: ManageAutomaticLookups, store: FakeAutomaticStore
) -> None:
    view = await manage.create(ANA, None, THURSDAYS)

    assert view.upcoming == (
        datetime(2026, 12, 3, 14, 0, tzinfo=MEXICO_CITY),
        datetime(2026, 12, 3, 14, 30, tzinfo=MEXICO_CITY),
        datetime(2026, 12, 3, 15, 0, tzinfo=MEXICO_CITY),
    )
    # Cinco jueves del 3 al 31 de diciembre, seis cada uno.
    assert view.total_runs == 30
    assert view.runs_per_day == 6
    [audit] = store.audits
    assert audit.payload["modo"] == "interval"
    assert audit.payload["intervalo"] == {
        "inicio": "14:00",
        "cada": 30,
        "cuantas": 6,
        "hasta": None,
    }
    assert audit.payload["desde"] is None


async def test_un_rango_de_fechas_no_corre_antes_ni_despues(
    manage: ManageAutomaticLookups, store: FakeAutomaticStore
) -> None:
    view = await manage.create(BENJI, None, RANGE)

    assert view.upcoming[0] == datetime(2026, 12, 4, 9, 0, tzinfo=MEXICO_CITY)
    assert view.total_runs == 5 * 13
    assert store.audits[0].payload["desde"] == "2026-12-04"
    assert store.audits[0].payload["intervalo"] == {
        "inicio": "09:00",
        "cada": 20,
        "cuantas": 13,
        "hasta": "13:00",
    }


async def test_el_rango_cuenta_para_el_tope_de_la_persona(
    manage: ManageAutomaticLookups,
) -> None:
    with pytest.raises(ScheduleValidationError, match="serían 13"):
        await manage.create(ANA, None, RANGE)
    # Otra de 6 los jueves sí cabe: 6 + 6 = 12.
    await manage.create(ANA, None, THURSDAYS)
    await manage.create(ANA, None, THURSDAYS)
    with pytest.raises(ScheduleValidationError, match="serían 18"):
        await manage.create(ANA, None, THURSDAYS)


async def test_no_se_crea_prendida_si_ya_no_le_queda_ninguna(
    manage: ManageAutomaticLookups, store: FakeAutomaticStore
) -> None:
    store.now = cdmx(1, 23)
    today_only = replace(THURSDAYS, days=(), starts_on=date(2026, 12, 1), ends_on=date(2026, 12, 1))

    with pytest.raises(ScheduleValidationError, match="ya no queda ninguna"):
        await manage.create(ANA, None, today_only)
    paused = await manage.create(ANA, None, replace(today_only, is_active=False))
    assert paused.total_runs == 0


async def test_cambiar_la_fecha_de_inicio_reinicia_pero_la_de_fin_no(
    manage: ManageAutomaticLookups, store: FakeAutomaticStore
) -> None:
    created = await manage.create(BENJI, None, RANGE)
    lookup_id = created.stored.lookup_id

    await manage.update(BENJI, None, lookup_id, replace(RANGE, ends_on=date(2026, 12, 9)))
    await manage.update(BENJI, None, lookup_id, replace(RANGE, starts_on=date(2026, 12, 5)))
    changed = await manage.update(
        BENJI, None, lookup_id, replace(RANGE, mode=ScheduleMode.TIMES, times=FORM.times)
    )

    assert store.restarts == [False, True, True]
    # De vuelta a horas fijas: las de FORM, sin regla de intervalo.
    assert changed.stored.draft.interval is None
    assert changed.stored.draft.schedule.times == (420, 900, 1380)


async def test_no_se_guarda_prendida_al_editar_si_ya_no_le_queda_ninguna(
    manage: ManageAutomaticLookups, store: FakeAutomaticStore
) -> None:
    # Benji, 03/12/2026: guardar una sin consultas por hacer no sirve de nada.
    today_only = replace(FORM, ends_on=date(2026, 12, 1))
    created = await manage.create(ANA, None, today_only)
    lookup_id = created.stored.lookup_id
    store.now = cdmx(1, 23, 30)

    # Ni cambiando solo la nota: la regla ya no tiene ninguna por delante.
    with pytest.raises(ScheduleValidationError, match="ya no queda ninguna"):
        await manage.update(ANA, None, lookup_id, replace(today_only, note="x"))
    # La guardada sigue ahí, sin tocar, y se puede pausar o alargar.
    assert store.items[lookup_id].draft.note == "Caso 123"
    paused = await manage.update(ANA, None, lookup_id, replace(today_only, is_active=False))
    assert paused.total_runs == 0
    longer = await manage.update(ANA, None, lookup_id, replace(FORM, ends_on=date(2026, 12, 2)))
    assert longer.total_runs == 3


async def test_acortar_la_fecha_de_fin_tambien_revisa_si_quedan(
    manage: ManageAutomaticLookups, store: FakeAutomaticStore
) -> None:
    created = await manage.create(ANA, None, FORM)
    store.now = cdmx(1, 23, 30)

    with pytest.raises(ScheduleValidationError, match="ya no queda ninguna"):
        await manage.update(
            ANA, None, created.stored.lookup_id, replace(FORM, ends_on=date(2026, 12, 1))
        )


async def test_una_sin_corridas_por_hacer_no_suma_al_tope_de_la_lista(
    manage: ManageAutomaticLookups, store: FakeAutomaticStore
) -> None:
    # Las tres de hoy (07:00, 15:00 y 23:00) y luego ninguna.
    await manage.create(BENJI, None, replace(FORM, ends_on=date(2026, 12, 1)))
    assert (await manage.mine(BENJI)).daily_runs == 3

    store.now = cdmx(1, 23, 30)

    assert (await manage.mine(BENJI)).daily_runs == 0
