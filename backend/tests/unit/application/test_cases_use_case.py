"""``ManageCases``: propias, ajenas solo para leer, números, trayecto y seguimiento."""

from dataclasses import replace
from datetime import date, datetime, timedelta
from typing import Any

import pytest

from app.application.audit import AuditEntry
from app.application.clock import MEXICO_CITY
from app.application.use_cases.automatic_lookups import AutomaticLookupForm, ManageAutomaticLookups
from app.application.use_cases.cases import (
    ACTION_CLOSED,
    ACTION_CREATED,
    ACTION_DELETED,
    ACTION_FOLLOW_STARTED,
    ACTION_NUMBER_ADDED,
    ACTION_NUMBER_REMOVED,
    ACTION_NUMBER_RENAMED,
    ACTION_REOPENED,
    ACTION_UPDATED,
    CaseForm,
    ManageCases,
    follow_note,
)
from app.domain.access import AuthUser, Role
from app.domain.automatic_plan import IntervalRequest, ScheduleMode
from app.domain.cases import (
    HISTORY_PAGE_SIZE,
    MAX_LABEL_CHARS,
    MAX_LINK_LOOKUPS,
    CaseStatus,
    TrackPoint,
)
from app.domain.errors import (
    CaseClosedError,
    CaseForbiddenError,
    CaseNotFoundError,
    CaseValidationError,
    ScheduleValidationError,
)
from app.domain.lookup import LookupSource, LookupStatus
from tests.unit.fake_automatic import FakeAutomaticStore
from tests.unit.fake_cases import NOW, FakeCaseStore

pytestmark = pytest.mark.anyio

ANA = AuthUser(7, "ana", "Ana", Role.USER)
IP = "198.51.100.7"
LOCAL_NOW = datetime(2026, 12, 1, 8, 0, tzinfo=MEXICO_CITY)
NUMBER = "5550000001"


@pytest.fixture
def store() -> FakeCaseStore:
    return FakeCaseStore()


@pytest.fixture
def automatic() -> FakeAutomaticStore:
    return FakeAutomaticStore(LOCAL_NOW)


@pytest.fixture
def cases(store: FakeCaseStore, automatic: FakeAutomaticStore) -> ManageCases:
    return ManageCases(store, ManageAutomaticLookups(automatic, lambda: automatic.now))


async def _new(cases: ManageCases, name: str = "Robo en Centro") -> int:
    return (await cases.create(ANA, IP, CaseForm(name, "Notas"))).summary.case_id


async def test_crear_ver_y_listar_una_carpeta(cases: ManageCases, store: FakeCaseStore) -> None:
    detail = await cases.create(
        ANA, IP, CaseForm("  Robo   en Centro ", "Notas", CaseStatus.CLOSED)
    )

    assert detail.summary.draft.name == "Robo en Centro"
    # Una carpeta nueva siempre empieza abierta, aunque pidan otra cosa.
    assert detail.summary.status is CaseStatus.OPEN
    assert [item.case_id for item in await cases.visible()] == [detail.summary.case_id]
    assert store.audits[-1].action == ACTION_CREATED
    assert store.audits[-1].payload == {"nombre": "Robo en Centro", "estado": "open"}


async def test_cerrar_reabrir_y_cambiar_quedan_en_la_bitacora(
    cases: ManageCases, store: FakeCaseStore
) -> None:
    case_id = await _new(cases)

    await cases.update(ANA, IP, case_id, CaseForm("Robo", "", CaseStatus.CLOSED))
    await cases.update(ANA, IP, case_id, CaseForm("Robo", "", CaseStatus.OPEN))
    renamed = await cases.update(ANA, IP, case_id, CaseForm("Robo 2", "", CaseStatus.OPEN))

    assert [audit.action for audit in store.audits[1:]] == [
        ACTION_CLOSED,
        ACTION_REOPENED,
        ACTION_UPDATED,
    ]
    assert renamed.summary.draft.name == "Robo 2"


async def test_la_carpeta_de_otro_se_ve_pero_no_se_cambia(
    cases: ManageCases, store: FakeCaseStore
) -> None:
    foreign = store.seed_foreign()

    seen = await cases.get(foreign)
    with pytest.raises(CaseForbiddenError):
        await cases.update(ANA, IP, foreign, CaseForm("Mía", ""))
    with pytest.raises(CaseForbiddenError):
        await cases.add_number(ANA, IP, foreign, NUMBER)
    with pytest.raises(CaseForbiddenError):
        await cases.delete(ANA, IP, foreign)

    assert seen.summary.own is False
    assert store.audits == []


async def test_una_carpeta_que_no_existe_es_404(cases: ManageCases) -> None:
    with pytest.raises(CaseNotFoundError):
        await cases.get(99)
    with pytest.raises(CaseNotFoundError):
        await cases.update(ANA, IP, 99, CaseForm("x", ""))


async def test_agregar_y_quitar_numeros_con_la_consulta_ligada(
    cases: ManageCases, store: FakeCaseStore
) -> None:
    case_id = await _new(cases)

    added = await cases.add_number(
        ANA, IP, case_id, "55 5000-0001", label="Sospechoso", lookup_id=4
    )
    again = await cases.add_number(ANA, IP, case_id, NUMBER)
    removed = await cases.remove_number(ANA, IP, case_id, NUMBER)

    assert added.summary.numbers == (NUMBER,)
    assert added.numbers[0].label == "Sospechoso"
    # Volver a agregarlo no borra su etiqueta.
    assert again.numbers[0].label == "Sospechoso"
    assert removed.summary.numbers == ()
    assert store.items[case_id].links == {4}
    added_audit = store.audits[1]
    assert added_audit.action == ACTION_NUMBER_ADDED
    # Nunca el número completo en la bitácora.
    assert added_audit.payload == {"numero": "55 •••• 0001", "consulta": 4}
    assert store.audits[-1].action == ACTION_NUMBER_REMOVED
    with pytest.raises(CaseNotFoundError):
        await cases.remove_number(ANA, IP, case_id, NUMBER)


async def test_una_carpeta_cerrada_no_cambia_sus_numeros(cases: ManageCases) -> None:
    case_id = await _new(cases)
    await cases.update(ANA, IP, case_id, CaseForm("Robo", "", CaseStatus.CLOSED))

    with pytest.raises(CaseClosedError):
        await cases.add_number(ANA, IP, case_id, NUMBER)


async def test_un_numero_invalido_no_llega_a_la_base(
    cases: ManageCases, store: FakeCaseStore
) -> None:
    case_id = await _new(cases)

    with pytest.raises(CaseValidationError):
        await cases.add_number(ANA, IP, case_id, "123")

    assert store.items[case_id].numbers == {}


async def test_borrar_la_deja_fuera_de_la_lista(cases: ManageCases, store: FakeCaseStore) -> None:
    case_id = await _new(cases)

    await cases.delete(ANA, IP, case_id)

    assert await cases.visible() == []
    assert store.audits[-1].action == ACTION_DELETED


def _point(lookup_id: int, minutes: int, *, in_case: bool, lat: float | None) -> TrackPoint:
    return TrackPoint(
        lookup_id=lookup_id,
        at=NOW + timedelta(minutes=minutes),
        source=LookupSource.A,
        status=LookupStatus.FOUND,
        lat=lat,
        lng=-99.1332 if lat is not None else None,
        radius_m=None,
        cell_id=None,
        in_case=in_case,
        automatic=False,
    )


async def test_el_trayecto_del_caso_o_con_todo_el_historial(
    cases: ManageCases, store: FakeCaseStore
) -> None:
    case_id = await _new(cases)
    await cases.add_number(ANA, IP, case_id, NUMBER)
    store.points[NUMBER] = [
        _point(1, 0, in_case=False, lat=19.40),
        _point(2, 10, in_case=True, lat=19.43),
        _point(3, 20, in_case=True, lat=None),
        _point(4, 30, in_case=True, lat=19.44),
    ]

    mine = await cases.track(case_id, NUMBER, include_all=False)
    everything = await cases.track(case_id, "+52 55 5000 0001", include_all=True)

    assert [point.lookup_id for point in mine.points] == [2, 3, 4]
    assert mine.summary.located == 2
    assert everything.summary.points == 4
    assert everything.include_all is True
    with pytest.raises(CaseNotFoundError):
        await cases.track(case_id, "5550000004", include_all=False)


# El seguimiento usa el mismo formulario que «Automáticas» (04/12/2026).
FOLLOW = AutomaticLookupForm(
    query=NUMBER,
    source=LookupSource.A,
    note="",
    times=(540, 600, 660),
    days=(),
    ends_on=date(2026, 12, 7),
    notify_email=False,
    is_active=True,
)
# Ocho horas fijas, una cada hora desde las 00:00: el máximo de un día.
EIGHT_TIMES = tuple(range(0, 8 * 60, 60))


def _follow(**changes: Any) -> AutomaticLookupForm:
    return replace(FOLLOW, **changes)


async def test_el_seguimiento_crea_una_busqueda_automatica_con_la_nota_del_caso(
    cases: ManageCases, store: FakeCaseStore, automatic: FakeAutomaticStore
) -> None:
    case_id = await _new(cases, "Robo en Centro")
    await cases.add_number(ANA, IP, case_id, NUMBER)

    detail, created = await cases.follow(
        ANA, IP, case_id, _follow(query="+52 55 5000 0001", is_active=False)
    )

    draft = created.stored.draft
    assert draft.note == "Caso: Robo en Centro"
    assert draft.schedule.times == (540, 600, 660)
    assert draft.query == NUMBER
    # Un seguimiento siempre empieza prendido.
    assert draft.is_active is True
    assert detail.numbers[0].follow is not None
    assert detail.numbers[0].follow.automatic_lookup_id == created.stored.lookup_id
    assert store.audits[-1].action == ACTION_FOLLOW_STARTED
    assert store.audits[-1].payload == {
        "numero": "55 •••• 0001",
        "busqueda_automatica": created.stored.lookup_id,
    }
    assert len(automatic.items) == 1


async def test_el_seguimiento_acepta_todo_lo_de_automaticas(
    cases: ManageCases, automatic: FakeAutomaticStore
) -> None:
    # Cada X minutos, días, rango de fechas, correos y una nota propia.
    case_id = await _new(cases, "Robo en Centro")
    await cases.add_number(ANA, IP, case_id, NUMBER)

    _, created = await cases.follow(
        ANA,
        IP,
        case_id,
        _follow(
            note="  Vigilar de noche ",
            times=(),
            mode=ScheduleMode.INTERVAL,
            interval=IntervalRequest(start=1200, every=120, count=3),
            days=(1, 3, 5),
            starts_on=date(2026, 12, 2),
            report_emails=("ana@example.com",),
            notify_email=True,
        ),
    )

    draft = created.stored.draft
    assert draft.note == "Vigilar de noche"
    assert draft.schedule.times == (0, 1200, 1320)
    assert draft.schedule.days == (1, 3, 5)
    assert draft.starts_on == date(2026, 12, 2)
    assert draft.report_emails == ("ana@example.com",)
    assert draft.notify_email is True


async def test_el_seguimiento_respeta_el_tope_y_el_numero(
    cases: ManageCases, automatic: FakeAutomaticStore
) -> None:
    case_id = await _new(cases)

    with pytest.raises(CaseNotFoundError):
        await cases.follow(ANA, IP, case_id, _follow())
    await cases.add_number(ANA, IP, case_id, NUMBER)
    # Una persona normal tiene 12 al día: 8 + 8 no caben (en dos números,
    # porque el mismo no se puede seguir dos veces).
    await cases.add_number(ANA, IP, case_id, OTHER)
    await cases.follow(ANA, IP, case_id, _follow(times=EIGHT_TIMES))
    with pytest.raises(ScheduleValidationError):
        await cases.follow(ANA, IP, case_id, _follow(query=OTHER, times=EIGHT_TIMES))
    # Horas encimadas (cada 15 minutos) y fin a más de 30 días: las reglas de F6.
    with pytest.raises(ScheduleValidationError):
        await cases.follow(ANA, IP, case_id, _follow(query=OTHER, times=(540, 555)))
    with pytest.raises(ScheduleValidationError):
        await cases.follow(ANA, IP, case_id, _follow(query=OTHER, ends_on=date(2027, 3, 1)))

    assert len(automatic.items) == 1


async def test_el_seguimiento_solo_en_carpeta_propia_y_abierta(
    cases: ManageCases, store: FakeCaseStore, automatic: FakeAutomaticStore
) -> None:
    foreign = store.seed_foreign()
    with pytest.raises(CaseForbiddenError):
        await cases.follow(ANA, IP, foreign, _follow())
    case_id = await _new(cases)
    await cases.add_number(ANA, IP, case_id, NUMBER)
    await cases.update(ANA, IP, case_id, CaseForm("Robo en Centro", "", CaseStatus.CLOSED))
    with pytest.raises(CaseClosedError):
        await cases.follow(ANA, IP, case_id, _follow())
    assert automatic.items == {}


async def test_no_se_sigue_dos_veces_un_numero_con_seguimiento_prendido(
    cases: ManageCases, automatic: FakeAutomaticStore
) -> None:
    # Doble clic en «Seguir»: el segundo no debe crear otra búsqueda que
    # siga consultando sin verse en la carpeta.
    case_id = await _new(cases)
    await cases.add_number(ANA, IP, case_id, NUMBER)
    await cases.follow(ANA, IP, case_id, _follow())

    with pytest.raises(CaseValidationError, match="ya tiene un seguimiento"):
        await cases.follow(ANA, IP, case_id, _follow())
    assert len(automatic.items) == 1


async def test_si_el_numero_se_quita_a_la_mitad_la_busqueda_no_queda_huerfana(
    cases: ManageCases, store: FakeCaseStore, automatic: FakeAutomaticStore
) -> None:
    case_id = await _new(cases)
    await cases.add_number(ANA, IP, case_id, NUMBER)

    async def gone(case_id: int, query: str, automatic_lookup_id: int, audit: AuditEntry) -> bool:
        del case_id, query, automatic_lookup_id, audit
        return False

    store.set_follow = gone  # type: ignore[method-assign]  # simula la carrera con «Quitar»

    with pytest.raises(CaseNotFoundError):
        await cases.follow(ANA, IP, case_id, _follow())
    assert automatic.items == {}


# --- «Editar» la etiqueta de un número (04/12/2026) --------------------------


async def test_editar_la_etiqueta_de_un_numero(cases: ManageCases, store: FakeCaseStore) -> None:
    case_id = await _new(cases)
    await cases.add_number(ANA, IP, case_id, NUMBER, label="Sospechoso 1")

    detail = await cases.rename_number(ANA, IP, case_id, "+52 55 5000 0001", "  Demo   Galaxy ")

    assert detail.numbers[0].label == "Demo Galaxy"
    assert store.audits[-1].action == ACTION_NUMBER_RENAMED
    assert store.audits[-1].payload == {"numero": "55 •••• 0001", "etiqueta": "Demo Galaxy"}
    # Vacía la quita.
    cleared = await cases.rename_number(ANA, IP, case_id, NUMBER, "")
    assert cleared.numbers[0].label == ""


async def test_editar_la_etiqueta_revisa_largo_numero_y_carpeta(
    cases: ManageCases, store: FakeCaseStore
) -> None:
    case_id = await _new(cases)
    await cases.add_number(ANA, IP, case_id, NUMBER, label="Sospechoso 1")
    audits = len(store.audits)

    with pytest.raises(CaseValidationError):
        await cases.rename_number(ANA, IP, case_id, NUMBER, "x" * (MAX_LABEL_CHARS + 1))
    with pytest.raises(CaseValidationError):
        await cases.rename_number(ANA, IP, case_id, "123", "Otro")
    with pytest.raises(CaseNotFoundError):
        await cases.rename_number(ANA, IP, case_id, OTHER, "Otro")
    with pytest.raises(CaseForbiddenError):
        await cases.rename_number(ANA, IP, store.seed_foreign(), NUMBER, "Otro")
    await cases.update(ANA, IP, case_id, CaseForm("Robo en Centro", "", CaseStatus.CLOSED))
    audits += 1
    with pytest.raises(CaseClosedError):
        await cases.rename_number(ANA, IP, case_id, NUMBER, "Otro")

    assert len(store.audits) == audits
    assert (await cases.get(case_id)).numbers[0].label == "Sospechoso 1"


def test_la_nota_del_seguimiento_se_recorta() -> None:
    assert follow_note("x" * 200) == "Caso: " + "x" * 74


# --- «Agregar número» con el historial propio (02/12/2026) -------------------

OTHER = "5550000004"


async def test_el_desplegable_sugiere_numeros_del_historial_por_su_principio(
    cases: ManageCases, store: FakeCaseStore
) -> None:
    case_id = await _new(cases)
    await cases.add_number(ANA, IP, case_id, NUMBER)
    store.history = {
        NUMBER: [_point(1, 0, in_case=False, lat=19.43), _point(2, 5, in_case=False, lat=None)],
        OTHER: [_point(3, 30, in_case=False, lat=19.44)],
        "5559999999": [_point(4, 40, in_case=False, lat=19.45)],
    }

    found = await cases.history_numbers(case_id, "+52 55 500")

    # El consultado más recientemente primero; el que ya está lo dice.
    assert [(item.query, item.in_case) for item in found] == [(OTHER, False), (NUMBER, True)]
    assert (found[1].lookups, found[1].located) == (2, 1)
    with pytest.raises(CaseValidationError):
        await cases.history_numbers(case_id, "5")
    with pytest.raises(CaseValidationError):
        await cases.history_numbers(case_id, "555 000 000 12")


async def test_el_historial_de_una_carpeta_ajena_no_se_busca(
    cases: ManageCases, store: FakeCaseStore
) -> None:
    foreign = store.seed_foreign()

    with pytest.raises(CaseForbiddenError):
        await cases.history_numbers(foreign, "55")
    with pytest.raises(CaseForbiddenError):
        await cases.history_lookups(foreign, NUMBER, None)
    with pytest.raises(CaseNotFoundError):
        await cases.history_numbers(99, "55")


async def test_las_consultas_de_un_numero_van_por_paginas_con_cursor(
    cases: ManageCases, store: FakeCaseStore
) -> None:
    case_id = await _new(cases)
    store.history = {
        NUMBER: [_point(index, index, in_case=False, lat=19.43) for index in range(1, 61)]
    }

    first = await cases.history_lookups(case_id, "55 5000 0001", None)
    second = await cases.history_lookups(case_id, NUMBER, first.next_before)

    assert len(first.items) == HISTORY_PAGE_SIZE
    assert first.items[0].lookup_id == 60
    assert first.next_before == 11
    assert [point.lookup_id for point in second.items] == list(range(10, 0, -1))
    assert second.next_before is None


async def test_agregar_un_numero_con_varias_consultas_o_todas(
    cases: ManageCases, store: FakeCaseStore
) -> None:
    case_id = await _new(cases)
    store.history = {
        NUMBER: [_point(index, index, in_case=False, lat=19.43) for index in (1, 2, 3)]
    }

    await cases.add_number(ANA, IP, case_id, NUMBER, label="Víctima", lookup_ids=[2, 1, 2])
    chosen = await cases.history_lookups(case_id, NUMBER, None)
    await cases.add_number(ANA, IP, case_id, NUMBER, link_all=True)
    everything = await cases.history_lookups(case_id, NUMBER, None)

    assert [point.in_case for point in chosen.items] == [False, True, True]
    assert all(point.in_case for point in everything.items)
    # Sin repetir, en el orden elegido; y «todas» queda dicho en la bitácora.
    assert store.audits[1].payload == {
        "numero": "55 •••• 0001",
        "consulta": None,
        "consultas": [2, 1],
    }
    assert store.audits[2].payload == {"numero": "55 •••• 0001", "consulta": None, "todas": True}


async def test_el_filtro_de_ubicacion_en_el_historial_y_en_todas(
    cases: ManageCases, store: FakeCaseStore
) -> None:
    case_id = await _new(cases)
    # 1 y 3 con coordenadas; 2 sin ellas. Otro número solo sin coordenadas.
    store.history = {
        NUMBER: [
            _point(1, 1, in_case=False, lat=19.43),
            _point(2, 2, in_case=False, lat=None),
            _point(3, 3, in_case=False, lat=19.44),
        ],
        "5550000002": [_point(7, 7, in_case=False, lat=None)],
    }

    with_location = await cases.history_lookups(case_id, NUMBER, None, located=True)
    without = await cases.history_lookups(case_id, NUMBER, None, located=False)
    numbers = await cases.history_numbers(case_id, "5550", located=True)
    # «Todas» con el filtro «Con ubicación», más la 2 elegida a mano.
    await cases.add_number(ANA, IP, case_id, NUMBER, link_all=True, located=True)
    only_located = set(store.items[case_id].links)
    await cases.add_number(ANA, IP, case_id, NUMBER, lookup_ids=[2], located=True)

    assert [point.lookup_id for point in with_location.items] == [3, 1]
    assert [point.lookup_id for point in without.items] == [2]
    assert [item.query for item in numbers] == [NUMBER]
    assert only_located == {1, 3}
    assert store.items[case_id].links == {1, 2, 3}
    # Sin «Todas», el filtro no se guarda ni cambia lo que se liga.
    assert store.last_links is not None
    assert store.last_links.located is None
    assert store.audits[1].payload == {
        "numero": "55 •••• 0001",
        "consulta": None,
        "todas": True,
        "con_ubicacion": True,
    }


async def test_no_se_ligan_mas_consultas_de_las_que_caben(
    cases: ManageCases, store: FakeCaseStore
) -> None:
    case_id = await _new(cases)

    with pytest.raises(CaseValidationError):
        await cases.add_number(ANA, IP, case_id, NUMBER, lookup_ids=range(1, MAX_LINK_LOOKUPS + 2))

    assert store.items[case_id].numbers == {}
