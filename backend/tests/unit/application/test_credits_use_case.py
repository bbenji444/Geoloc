"""Créditos de consulta (ADR-0010): ``ManageCredits`` y el cobro en ``RunLookup``.

Todo en memoria (``FakeCredits``). Lo que cuenta:

- se cobra 1 crédito por consulta **respondida** (con o sin ubicación, o «no
  está»), una sola vez aunque se pregunte a Telcel y Altán a la vez;
- un error de la compañía o una cancelación no cobran;
- sin créditos no se pregunta a nadie, ni se gasta un lugar del freno;
- los superusuarios no gastan ni se revisan;
- una lista de consultas en curso aparta los créditos que va a gastar.
"""

import asyncio
import itertools
import logging

import pytest

from app.application.use_cases.credits import (
    ACTION_APPROVED,
    ACTION_BALANCE_SET,
    ACTION_REJECTED,
    ACTION_REQUESTED,
    ManageCredits,
)
from app.application.use_cases.lookup import LookupRequest, RunLookup
from app.application.use_cases.lookup_jobs import JobState, LookupJobs
from app.domain.access import AuthUser, Role
from app.domain.credits import (
    CreditRequestClosedError,
    CreditRequestStatus,
    InsufficientCreditsError,
    InvalidCreditBalanceError,
    InvalidCreditRequestError,
)
from app.domain.errors import ForbiddenError, NotFoundError
from app.domain.lookup import LookupSource, LookupStatus, SourceRecord, SourceUnavailableError
from tests.unit.fake_credits import FakeCredits
from tests.unit.fake_lookup import FakeClock, FakeLimiter, FakeLog, ScriptedSource

pytestmark = pytest.mark.anyio

BENJI = AuthUser(1, "benji", "Benji", Role.SUPERUSER)
PRUEBA = AuthUser(3, "prueba", "Prueba", Role.USER)
# Números simulados.
PHONE = "5550000001"
POINT = SourceRecord(cell_id="10000001", lat="19.4234", lng="-99.1252")
NO_COORDS = SourceRecord(cell_id="10000001")


def _store(balance: int = 0) -> FakeCredits:
    return FakeCredits([BENJI, PRUEBA], {PRUEBA.user_id: balance})


def _lookup(
    store: FakeCredits, answers: dict[LookupSource, object], limiter: FakeLimiter | None = None
) -> tuple[RunLookup, ScriptedSource, FakeLog]:
    source = ScriptedSource(answers)
    log = FakeLog()
    run = RunLookup(
        source, log, limiter or FakeLimiter(), FakeClock(), credit_gate=ManageCredits(store)
    )
    return run, source, log


# --- Ver, pedir, aprobar y asignar -----------------------------------------


async def test_mis_creditos_trae_saldo_y_solicitudes_con_mi_nombre() -> None:
    store = _store(25)
    manage = ManageCredits(store)
    await manage.ask(PRUEBA, 50, "  Caso 1 ", ip="10.0.0.9")

    mine = await manage.mine(PRUEBA)

    assert mine.balance == 25
    [request] = mine.requests
    assert (request.amount, request.note, request.display_name) == (50, "Caso 1", "Prueba")
    assert request.status is CreditRequestStatus.PENDING
    [audit] = store.audits
    assert (audit.action, audit.actor.user_id, audit.actor.ip) == (
        ACTION_REQUESTED,
        "prueba",
        "10.0.0.9",
    )


async def test_el_superusuario_es_ilimitado() -> None:
    mine = await ManageCredits(_store()).mine(BENJI)
    assert mine.balance is None


async def test_pedir_fuera_de_rango_no_guarda_nada() -> None:
    store = _store()
    with pytest.raises(InvalidCreditRequestError):
        await ManageCredits(store).ask(PRUEBA, 0, "")
    assert store.requests == []


async def test_aprobar_suma_y_rechazar_no() -> None:
    store = _store(5)
    manage = ManageCredits(store)
    first = await manage.ask(PRUEBA, 50, "")
    second = await manage.ask(PRUEBA, 20, "")

    approved = await manage.decide(BENJI, first.request_id, approve=True)
    rejected = await manage.decide(BENJI, second.request_id, approve=False)

    assert approved.status is CreditRequestStatus.APPROVED
    assert rejected.status is CreditRequestStatus.REJECTED
    assert store.balances[PRUEBA.user_id] == 55
    assert [a.action for a in store.audits[-2:]] == [ACTION_APPROVED, ACTION_REJECTED]
    with pytest.raises(CreditRequestClosedError):
        await manage.decide(BENJI, first.request_id, approve=True)
    assert store.balances[PRUEBA.user_id] == 55


async def test_solo_el_superusuario_decide_ve_todo_y_asigna() -> None:
    manage = ManageCredits(_store())
    request = await manage.ask(PRUEBA, 50, "")
    with pytest.raises(ForbiddenError):
        await manage.decide(PRUEBA, request.request_id, approve=True)
    with pytest.raises(ForbiddenError):
        await manage.all_requests(PRUEBA)
    with pytest.raises(ForbiddenError):
        await manage.people(PRUEBA)
    with pytest.raises(ForbiddenError):
        await manage.set_balance(PRUEBA, PRUEBA.user_id, 1000)


async def test_asignar_un_saldo() -> None:
    store = _store(5)
    manage = ManageCredits(store)

    person = await manage.set_balance(BENJI, PRUEBA.user_id, 40, ip="10.0.0.1")

    assert (person.user_id, person.balance) == (PRUEBA.user_id, 40)
    assert store.audits[-1].action == ACTION_BALANCE_SET
    people = {p.user_id: p.balance for p in await manage.people(BENJI)}
    assert people == {BENJI.user_id: None, PRUEBA.user_id: 40}
    with pytest.raises(InvalidCreditBalanceError):
        await manage.set_balance(BENJI, PRUEBA.user_id, -1)
    with pytest.raises(InvalidCreditBalanceError):
        await manage.set_balance(BENJI, BENJI.user_id, 10)
    with pytest.raises(NotFoundError):
        await manage.set_balance(BENJI, 999, 10)


async def test_todas_las_solicitudes_pendientes_primero() -> None:
    manage = ManageCredits(_store())
    first = await manage.ask(PRUEBA, 10, "")
    await manage.ask(PRUEBA, 20, "")
    await manage.decide(BENJI, (await manage.ask(PRUEBA, 30, "")).request_id, approve=False)

    items = await manage.all_requests(BENJI)

    assert [i.amount for i in items] == [20, 10, 30]
    assert items[1].request_id == first.request_id


# --- El cobro en cada consulta ----------------------------------------------


@pytest.mark.parametrize(
    ("answer", "status"),
    [
        (POINT, LookupStatus.FOUND),
        (NO_COORDS, LookupStatus.FOUND_WITHOUT_COORDINATES),
        (None, LookupStatus.NOT_FOUND),
    ],
)
async def test_una_consulta_respondida_cobra_uno(answer: object, status: LookupStatus) -> None:
    store = _store(3)
    run, _, _ = _lookup(store, {LookupSource.A: answer})

    outcome = await run.run(PRUEBA, LookupRequest(LookupSource.A, PHONE))

    assert outcome.status is status
    assert store.balances[PRUEBA.user_id] == 2


async def test_en_modo_automatico_se_cobra_una_sola_vez() -> None:
    store = _store(3)
    run, source, log = _lookup(store, {LookupSource.A: None, LookupSource.B: None})

    outcome = await run.run(PRUEBA, LookupRequest(None, PHONE))

    assert outcome.status is LookupStatus.NOT_FOUND
    assert sorted(source.asked) == sorted(LookupSource)
    assert len(log.entries) == 2
    assert store.charges == [PRUEBA.user_id]
    assert store.balances[PRUEBA.user_id] == 2


async def test_un_error_de_la_compania_no_cobra() -> None:
    store = _store(3)
    error = SourceUnavailableError("La compañía no respondió.", source=LookupSource.A)
    run, _, _ = _lookup(store, {LookupSource.A: error})

    with pytest.raises(SourceUnavailableError):
        await run.run(PRUEBA, LookupRequest(LookupSource.A, PHONE))

    assert store.charges == []
    assert store.balances[PRUEBA.user_id] == 3


async def test_una_consulta_cancelada_no_cobra() -> None:
    store = _store(3)
    run, source, _ = _lookup(store, {LookupSource.A: "wait"})
    task = asyncio.create_task(run.run(PRUEBA, LookupRequest(LookupSource.A, PHONE)))
    for _ in range(5):
        await asyncio.sleep(0)

    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

    assert source.cancelled == [LookupSource.A]
    assert store.charges == []


async def test_sin_creditos_no_se_pregunta_ni_se_gasta_el_freno() -> None:
    store = _store(0)
    limiter = FakeLimiter()
    run, source, log = _lookup(store, {LookupSource.A: POINT}, limiter)

    with pytest.raises(InsufficientCreditsError):
        await run.run(PRUEBA, LookupRequest(LookupSource.A, PHONE))

    assert source.asked == []
    assert log.entries == []
    assert limiter.counted == []


async def test_el_superusuario_no_gasta() -> None:
    store = _store()
    run, _, _ = _lookup(store, {LookupSource.A: POINT})

    outcome = await run.run(BENJI, LookupRequest(LookupSource.A, PHONE))

    assert outcome.status is LookupStatus.FOUND
    assert store.charges == []


async def test_si_falla_el_cobro_la_consulta_no_se_pierde(caplog: pytest.LogCaptureFixture) -> None:
    store = _store(3)
    store.fail_charge = True
    run, _, _ = _lookup(store, {LookupSource.A: POINT})

    with caplog.at_level(logging.ERROR):
        outcome = await run.run(PRUEBA, LookupRequest(LookupSource.A, PHONE))

    assert outcome.status is LookupStatus.FOUND
    assert "No se pudo cobrar" in caplog.text
    assert PHONE not in caplog.text


async def test_una_lista_en_curso_aparta_sus_creditos() -> None:
    store = _store(2)
    run, source, _ = _lookup(store, {LookupSource.A: "wait"})
    ids = (f"{n:032x}" for n in itertools.count(1))
    jobs = LookupJobs(run, clock=FakeClock(), new_id=lambda: next(ids))

    first = await jobs.start(PRUEBA, LookupRequest(LookupSource.A, PHONE))
    second = await jobs.start(PRUEBA, LookupRequest(LookupSource.A, "5550000004"))
    with pytest.raises(InsufficientCreditsError):
        await jobs.start(PRUEBA, LookupRequest(LookupSource.A, "5550006666"))

    source.release.set()
    for _ in range(10):
        await asyncio.sleep(0)
    states = [job.state for job in jobs.status(PRUEBA, [first.job_id, second.job_id])]
    assert states == [JobState.DONE, JobState.DONE]
    assert store.balances[PRUEBA.user_id] == 0
